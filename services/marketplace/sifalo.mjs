import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { formatUsd, parseUsd, priceBasket } from './quote.mjs';
import { requestJson } from './http.mjs';
import { transaction } from './storage.mjs';
import { sandboxWallet, walletTag, checkVerifiedWallet } from './wallet.mjs';

const GATEWAY = 'https://spay-api.sifalo.net/gateway/';
const CHECKOUT = 'https://pay.sifalo.net/checkout/';
const idOk = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const validSecret = value => typeof value === 'string' && value.length > 0 && !/[\x00-\x20\x7F]/.test(value);

function signedPayload(raw, headers, secret) {
  if (!Buffer.isBuffer(raw) || raw.length > 32768 || !validSecret(secret)) throw new Error('Invalid webhook');
  const h = new Headers(headers);
  const stamp = h.get('x-sifalo-timestamp');
  const digest = h.get('x-sifalo-signature');
  const eventId = h.get('x-sifalo-delivery-id');
  if (!/^\d{10}$/.test(stamp) || !/^v1=[a-f0-9]{64}$/i.test(digest) ||
      !idOk(eventId) || Math.abs(Math.floor(Date.now() / 1000) - Number(stamp)) > 300)
    throw new Error('Invalid webhook');
  const expected = createHmac('sha256', secret).update(stamp + '.').update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(digest.slice(3), 'hex'))) throw new Error('Invalid webhook');
  let row;
  try { row = JSON.parse(raw.toString('utf8')); } catch { throw new Error('Invalid webhook'); }
  if (row?.event_id !== eventId || !idOk(row.order_id) || !idOk(row.sid)) throw new Error('Invalid webhook');
  return row;
}

function stateOf(row, order, sid) {
  if (row?.order_id !== order.order_id || row.sid !== sid || row.currency !== 'USD' ||
      row.txn_type !== 'DEBIT' || parseUsd(row.amount) !== order.amount) throw new Error('Payment mismatch');
  if (row.status === 'success' && (row.code === 601 || row.code === '601')) return 'paid';
  if (row.status === 'pending' && [603, '603'].includes(row.code)) return 'pending';
  if (row.status === 'failed' && [600, 604, '600', '604'].includes(row.code)) return 'failed';
  return 'review';
}

// This package deliberately has no production Sifalo endpoint or environment toggle for live charges.
// Data passed to begin() must come from a trusted, owner-authorized, locked server quote.
export function createSifalo(db, {
  staging = false, user, key, webhookSecret, siteOrigin, fetcher,
  walletStaging = false, walletBindingSecret
} = {}) {
  const sessions = new Map();
  const pending = new Map();
  const get = id => db.prepare('SELECT * FROM checkout WHERE order_id=?').get(id);

  const intentFor = orderId => db.prepare('SELECT * FROM wallet_intents WHERE order_id=?').get(orderId);

  function ready() {
    if (staging !== true || typeof fetcher !== 'function' || !validSecret(user) || user.includes(':') ||
        !validSecret(key)) throw new Error('Sifalo staging disabled');
    const origin = new URL(siteOrigin);
    if (origin.protocol !== 'https:' || origin.origin !== siteOrigin)
      throw new Error('Invalid trusted return origin');
  }

  async function post(path, payload) {
    ready();
    const auth = Buffer.from(user + ':' + key).toString('base64');
    return requestJson(fetcher, GATEWAY + path, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 120_000, 32768);
  }

  function checkedOrder({ orderId, lockedBasket, confirmed, revision, owner }) {
    ready();
    if (!idOk(orderId) || !idOk(revision) || confirmed !== true)
      throw new Error('A confirmed, versioned order is required');
    const basket = priceBasket(lockedBasket);
    if (basket.state !== 'priced') throw new Error(basket.state);
    const snapshot = createHash('sha256').update(JSON.stringify({ revision, basket, lines: lockedBasket.lines, owner })).digest('hex');
    return { orderId, basket, snapshot };
  }

  async function begin(record) {
    const { orderId, basket, snapshot } = checkedOrder(record);
    const previous = transaction(db, () => {
      const old = get(orderId);
      if (old && old.snapshot !== snapshot) throw new Error('Order changed, reconcile before retrying');
      if (!old) db.prepare("INSERT INTO checkout VALUES (?,?,?,'opening',NULL)").run(orderId, snapshot, basket.totalCents);
      return old;
    });
    if (previous) {
      if (previous.state === 'paid') return { state: 'paid' };
      if (intentFor(orderId)) return { state:'review' };
      if (pending.has(orderId)) return pending.get(orderId);
      const session = sessions.get(orderId);
      if (previous.state === 'open' && session?.expiry > Date.now()) return { state: 'open', redirect: session.redirect };
      sessions.delete(orderId);
      return { state: 'review' }; // An ambiguous timeout or restart must not create a second session.
    }

    const task = (async () => {
      try {
        const callback = new URL('/pay/return', siteOrigin);
        callback.searchParams.set('order_id', orderId);
        const session = await post('', { gateway: 'checkout', amount: formatUsd(basket.totalCents),
          currency: 'USD', return_url: callback.href });
        if (![session?.key, session?.token].every(s => validSecret(s) && s.length < 4096))
          throw new Error('Missing checkout session');
        const to = new URL(CHECKOUT);
        to.searchParams.set('key', session.key);
        to.searchParams.set('token', session.token);
        const change = db.prepare("UPDATE checkout SET state='open' WHERE order_id=? AND state='opening'").run(orderId);
        if (!change.changes) return { state: get(orderId).state === 'paid' ? 'paid' : 'review' };
        const now = Date.now();
        for (const [id, entry] of sessions) if (entry.expiry <= now) sessions.delete(id);
        sessions.set(orderId, { expiry: now + 300_000, redirect: to.href });
        return { state: 'open', redirect: to.href };
      } catch {
        db.prepare("UPDATE checkout SET state='review' WHERE order_id=? AND state='opening'").run(orderId);
        throw new Error('Checkout requires reconciliation');
      } finally {
        pending.delete(orderId);
      }
    })();
    pending.set(orderId, task);
    return task;
  }

  function walletReady() {
    ready();
    if (walletStaging !== true || !validSecret(walletBindingSecret) || walletBindingSecret.length < 32 ||
        walletBindingSecret === webhookSecret || walletBindingSecret === key) {
      throw new Error('Sandbox wallets disabled');
    }
  }
  function checkedWalletOrder(record) {
    walletReady();
    if (typeof record?.owner !== 'string' || !record.owner.trim()) throw new Error('Missing wallet owner');
    return checkedOrder(record);
  }
  function remember(orderId, sid, result) {
    // The same unique SID namespace covers hosted and native payments. A racing verified
    // webhook may already have finished, in which case never demote the paid state.
    return transaction(db, () => {
      const fresh = get(orderId);
      if (fresh.sid && fresh.sid !== sid) throw new Error('Unexpected transaction');
      if (fresh.state === 'paid') return 'paid';
      const prior = intentFor(orderId).last_result;
      const next = ['failed','insufficient'].includes(prior) ? prior : result;
      db.prepare('UPDATE checkout SET state=?,sid=? WHERE order_id=?')
        .run(next === 'pending' ? 'open' : 'review',sid,orderId);
      db.prepare('UPDATE wallet_intents SET last_result=? WHERE order_id=?').run(next,orderId);
      return next;
    });
  }

  async function wallet(record, {method,account}) {
    const { orderId, basket, snapshot } = checkedWalletOrder(record);
    const request = sandboxWallet(method,account);
    const tag = walletTag(walletBindingSecret,orderId,method,request.account);
    const prior = transaction(db, () => {
      const previous = get(orderId);
      if (previous) {
        if (previous.snapshot !== snapshot) throw new Error('Quote changed');
        if (previous.state === 'paid') return 'paid';
        const same = intentFor(orderId);
        if (!same || same.method !== method || same.account_tag !== tag) return 'review';
        return same.last_result;
      }
      db.prepare("INSERT INTO checkout VALUES (?,?,?,'opening',NULL)").run(orderId,snapshot,basket.totalCents);
      db.prepare("INSERT INTO wallet_intents VALUES (?,?,?,'review')").run(orderId,method,tag);
      return null;
    });
    // Never issue the charge a second time, even after a crash or a change of method.
    if (prior) return { state:prior };
    try {
      const reply = await post('', { gateway:request.gateway, account:request.account,
        amount:formatUsd(basket.totalCents), currency:'USD', order_id:orderId });
      if (!idOk(reply?.sid)) throw new Error('Missing debit reference');
      const waiting = reply.code === '603' || reply.code === 603;
      const state = remember(orderId, reply.sid, waiting ? 'pending' : 'review');
      if (waiting || state === 'paid') return {state};
      // The charge reply alone never advances the order.
      return { state:(await verify({orderId,sid:reply.sid}, null, true)).state };
    } catch {
      db.prepare("UPDATE checkout SET state='review' WHERE order_id=? AND state='opening'").run(orderId);
      return { state:get(orderId).state === 'paid' ? 'paid' : 'review' };
    }
  }

  async function walletStatus(record) {
    const { orderId, snapshot } = checkedWalletOrder(record);
    const order = get(orderId);
    if (!order || order.snapshot !== snapshot || !intentFor(orderId)) throw new Error('Unknown wallet order');
    if (order.state === 'paid') return { state:'paid' };
    // A timeout can leave us without a SID. Look up the unique order ID once per
    // explicit status request, while still checking the complete, immutable intent.
    try {
      return { state:(await verify({orderId,sid:order.sid}, null, true)).state };
    } catch {
      return { state:'review' };
    }
  }

  async function verify({ orderId, sid }, signed = null, walletPoll = false) {
    ready();
    if (!idOk(orderId) || !(walletPoll && sid === null || idOk(sid))) throw new Error('Invalid transaction reference');
    const order = get(orderId);
    if (!order) throw new Error('Order not found');
    const intent = intentFor(orderId);
    if (walletPoll && !intent) throw new Error('Unknown wallet order');
    if (signed) {
      if (signed.txn_type === 'REFUND') return { state: 'refund-review', changed: false };
      stateOf(signed, order, sid);
      const delivered = db.prepare('SELECT order_id,sid FROM deliveries WHERE event_id=?').get(signed.event_id);
      if (delivered) {
        if (delivered.order_id !== orderId || delivered.sid !== sid) throw new Error('Delivery mismatch');
        return { state: order.state, changed: false };
      }
    }
    if (order.state === 'paid') {
      if (order.sid !== sid) throw new Error('Duplicate payment requires review');
      return { state: 'paid', changed: false };
    }
    // Never trust a browser status. Always authenticate against Sifalo's merchant-scoped v2 lookup.
    if (intent) {
      walletReady();
      if (!walletPoll && !signed) throw new Error('Use the wallet status route');
      if (order.sid && sid !== order.sid) throw new Error('Unexpected transaction');
    }
    const verified = await post('v2/verify.php', sid ? { sid } : { order_id:orderId });
    if (!sid) sid = verified?.sid;
    if (!idOk(sid)) throw new Error('Missing verified debit reference');
    const state = stateOf(verified, order, sid);
    if (intent) {
      checkVerifiedWallet(walletBindingSecret,intent,verified);
      if (state !== 'paid') {
        const result = state === 'failed' && String(verified.code) === '604' ? 'insufficient' : state;
        return {state:remember(orderId,sid,result),changed:false};
      }
    }
    if (state !== 'paid') return { state, changed: false };
    const changed = transaction(db, () => {
      const fresh = get(orderId);
      if (fresh.state === 'paid') {
        if (fresh.sid !== sid) throw new Error('Duplicate payment requires review');
        return false;
      }
      if (fresh.sid && fresh.sid !== sid) throw new Error('Unexpected transaction');
      if (db.prepare('SELECT 1 FROM checkout WHERE sid=? AND order_id<>?').get(sid,orderId)) throw new Error('Transaction already assigned');
      if (intent) db.prepare("UPDATE wallet_intents SET last_result='paid' WHERE order_id=?").run(orderId);
      if (signed) db.prepare('INSERT INTO deliveries VALUES (?,?,?)').run(signed.event_id, orderId, sid);
      db.prepare("UPDATE checkout SET state='paid', sid=? WHERE order_id=?").run(sid, orderId);
      db.prepare('INSERT INTO payment_events VALUES (?,?,?)').run(orderId, sid, fresh.amount);
      return true;
    });
    sessions.delete(orderId);
    return { state: 'paid', changed };
  }

  return {
    begin, wallet, walletStatus,
    verifyReturn: refs => verify(refs),
    webhook: async (rawBody, headers) => {
      ready();
      const signed = signedPayload(rawBody, headers, webhookSecret);
      return verify({ orderId: signed.order_id, sid: signed.sid }, signed);
    }
  };
}
