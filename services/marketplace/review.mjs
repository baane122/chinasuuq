// Runnable review fixture with synthetic identities and products, isolated from real merchant systems.
// Only the built-in loopback client sends packets. No credentials, remote hosts or live mode are accepted.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openLedger, grantFreeAllowance } from './storage.mjs';
import { createSearch } from './search.mjs';
import { createSifalo } from './sifalo.mjs';
import { priceBasket } from './quote.mjs';
import { createHandler } from './routes.mjs';

const origin = 'https://review.invalid';
const sale = { sid:'TEST-1', order_id:'CS-1', amount:'162.00', currency:'USD',
  status:'success', code:601, txn_type:'DEBIT' };

// Applies to trusted account evidence only. No public route accepts billing, role or cap parameters.
export function freePlanAllowed(evidence, now = Date.now()) {
  const max = evidence?.provider === 'apify' ? 5_000_000 : evidence?.provider === 'apish' ? 1_000 : 0;
  return max > 0 && evidence.plan === 'free' && evidence.paidBalance === 0 &&
    evidence.allowOverage === false && evidence.autoRecharge === false && evidence.hardStop === true &&
    Number.isSafeInteger(evidence.remaining) && evidence.remaining > 0 && evidence.remaining <= max &&
    Number.isSafeInteger(evidence.cap) && evidence.cap > 0 && evidence.cap <= evidence.remaining &&
    Number.isSafeInteger(evidence.checkedAt) && evidence.checkedAt <= now && now - evidence.checkedAt < 300_000 &&
    Number.isSafeInteger(evidence.expiresAt) && evidence.expiresAt > now + 120_000 &&
    evidence.expiresAt - now <= 32 * 86_400_000;
}

function prepare(db) {
  db.exec(`
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS review_skus (
      id TEXT PRIMARY KEY, title TEXT, somali TEXT, cents INTEGER NOT NULL, minimum INTEGER NOT NULL,
      inventory INTEGER NOT NULL, permitted INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_orders (
      id TEXT PRIMARY KEY, owner TEXT, sku TEXT REFERENCES review_skus(id), quantity INTEGER NOT NULL,
      accepted_cents INTEGER NOT NULL, confirmed INTEGER NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO review_skus VALUES ('earbuds','Wireless earbuds','Sameecado bilaa fiilo ah',1250,5,50,1);
    INSERT OR IGNORE INTO review_orders VALUES ('CS-1','review-customer','earbuds',12,16200,1);
    CREATE TABLE IF NOT EXISTS review_journal (
      order_id TEXT PRIMARY KEY, sid TEXT UNIQUE NOT NULL, cents INTEGER NOT NULL,
      snapshot TEXT NOT NULL, verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE TABLE IF NOT EXISTS review_refunds (
      event_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, sid TEXT NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS reviewed_debit AFTER INSERT ON payment_events BEGIN
      SELECT CASE WHEN NOT EXISTS(
        SELECT 1 FROM checkout c JOIN review_orders o ON c.order_id=o.id
        WHERE c.order_id=NEW.order_id AND c.state='paid' AND c.sid=NEW.sid AND
        c.amount=NEW.amount AND o.accepted_cents=NEW.amount AND o.confirmed=1
      ) THEN RAISE(ABORT, 'Unconfirmed settlement') END;
      INSERT INTO review_journal(order_id,sid,cents,snapshot)
        SELECT NEW.order_id,NEW.sid,NEW.amount,snapshot FROM checkout WHERE order_id=NEW.order_id;
    END;
  `);
}

function application(db, plan) {
  prepare(db);
  const calls = { sessions:0, verifications:0, searches:0 };
  const secret = randomUUID();
  const sessions = new Map();
  const tokens = {};
  for (const role of ['guest','customer','buyer','admin']) {
    tokens[role] = randomUUID();
    sessions.set(tokens[role], {role, userId:role === 'guest' ? null : 'review-' + role,
      scope:'review-' + role, allowed:true });
  }

  function lockedOrder(orderId, context) {
    const row = db.prepare(`SELECT o.*, s.cents, s.minimum, s.inventory, s.permitted
      FROM review_orders o JOIN review_skus s ON o.sku=s.id WHERE o.id=? AND o.owner=?`).get(orderId,context.userId);
    if (!row || !row.confirmed || !row.permitted || row.inventory < row.quantity) return null;
    const lockedBasket = { lines:[{sku:row.sku, unitCents:row.cents, min:row.minimum, quantity:row.quantity}] };
    const computed = priceBasket(lockedBasket);
    if (computed.state !== 'priced' || computed.totalCents !== row.accepted_cents) throw new Error('Requote required');
    return { orderId, owner:row.owner, revision:'review-v1', lockedBasket, confirmed:true };
  }

  const sifalo = createSifalo(db, {
    staging:true, user:'review', key:randomUUID(), webhookSecret:secret, siteOrigin:origin,
    fetcher:async (url, init) => {
      const body = JSON.parse(init.body);
      if (url === 'https://spay-api.sifalo.net/gateway/' && body.amount === sale.amount &&
        body.currency === sale.currency && body.gateway === 'checkout' &&
        body.return_url === origin + '/pay/return?order_id=CS-1') {
        calls.sessions++;
        return Response.json({ key:'simulated', token:'no-payment' });
      }
      if (url === 'https://spay-api.sifalo.net/gateway/v2/verify.php' && body.sid === sale.sid) {
        calls.verifications++;
        return Response.json(sale);
      }
      throw new Error('Unknown fixture request');
    }
  });
  const payments = {
    // Never expose even a staging redirect through this review harness.
    begin:async record => ({ state:(await sifalo.begin(record)).state, mode:'simulation' }),
    webhook:sifalo.webhook, verifyReturn:sifalo.verifyReturn
  };

  // Lowest spend uses local-only by default. Optional, synthetic 1688 photo matches use a single result.
  const free = () => plan?.provider === 'apify' && freePlanAllowed(plan);
  if (free() && !db.prepare("SELECT 1 FROM budgets WHERE provider='apify'").get()) {
    grantFreeAllowance(db,{provider:'apify',units:plan.cap,expiresAt:plan.expiresAt,freeOnlyConfirmed:true});
  }
  const search = createSearch(db,{
    local:async q => {
      if (!['1688','auto'].includes(q.market)) return [];
      // Synthetic source ID for testing link matching. No marketplace lookup is made.
      const rows = db.prepare(`SELECT id,title,somali,cents,minimum FROM review_skus WHERE permitted=1 AND inventory>=minimum`)
        .all().map(row => ({ ...row, market:'1688', productId:row.id === 'earbuds' ? '123' : null }));
      return rows.filter(row=>{
        if (q.kind === 'link') return row.productId === q.productId;
        if (q.kind === 'photo') return q.imageRef === row.id;
        return (row.title + ' ' + row.somali).toLowerCase().includes(q.text);
      });
    },
    enabled:free(), limit:1, approvedMarkets:['1688'], apifyToken:'simulated',
    authorize:(q,ctx)=>{
      if (!free() || ctx.role !== 'buyer' || q.kind !== 'photo' || q.imageRef !== 'supplier-approved') return false;
      const row = db.prepare("SELECT * FROM budgets WHERE provider='apify'").get();
      return row?.granted === plan.cap && row.expires_at === plan.expiresAt && row.reserved + 200 <= plan.remaining;
    },
    photoOrigin:origin, resolvePhoto:()=>origin + '/approved/fixture-photo.jpg',
    fetcher:async (url,init)=>{
      const u = new URL(url);
      const body = JSON.parse(init.body);
      if (!free() || u.origin !== 'https://api.apify.com' ||
        u.pathname !== '/v2/actors/topapi~1688-image-search-scraper/run-sync-get-dataset-items' ||
        u.searchParams.get('maxTotalChargeUsd') !== '0.000200' ||
        body.maxResultsPerImage!==1 || body.includeDetails !== false) throw new Error('Unapproved search');
      calls.searches++;
      return Response.json([{ title:'Sample sourcing lead',offerId:'888',price:3.5,currency:'CNY' }]);
    }
  });
  const handle = createHandler({
    db, search, payments, lockedOrder,
    readContext:req=>{
      if (req.headers.has('origin') && req.headers.get('origin')!==origin) return null;
      const bearer = /^Bearer ([a-f0-9-]+)$/.exec(req.headers.get('authorization') || '');
      return bearer && sessions.get(bearer[1]);
    },
    queueRefund:event=>db.prepare(`INSERT INTO review_refunds VALUES (?,?,?) ON CONFLICT(event_id) DO NOTHING`)
      .run(event.eventId,event.orderId,event.sid)
  });
  function event(refund=false) {
    const stamp = String(Math.floor(Date.now()/1000));
    const data = refund ? {...sale, txn_type:'REFUND',status:'refunded',code:605,sid:'REF-1',ref_txn_sid:sale.sid,
      event_id:'event-refund'} : {...sale,event_id:'event-success'};
    const body = JSON.stringify(data);
    const sig = createHmac('sha256',secret).update(stamp+'.'+body).digest('hex');
    return {body, headers:{'x-sifalo-delivery-id':data.event_id,'x-sifalo-timestamp':stamp,'x-sifalo-signature':'v1='+sig}};
  }
  return { handle,tokens,event,calls };
}

export async function startReview(file, plan = null) {
  const db = openLedger(file);
  const {handle,tokens,event,calls} = application(db, plan);
  const server = createServer(async (incoming, outgoing)=>{
    try {
      if (incoming.headers.host !== '127.0.0.1:'+server.address().port ||
        !/^\/[a-z0-9/?=&_-]+$/i.test(incoming.url) || !['GET','POST'].includes(incoming.method))
        throw new Error('Invalid loopback request');
      const request = new Request(origin + incoming.url, {
        method:incoming.method, headers:incoming.headers, duplex:'half',
        body:incoming.method==='POST' ? incoming : undefined
      });
      const result = await handle(request);
      outgoing.writeHead(result.status,Object.fromEntries(result.headers));
      outgoing.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      outgoing.writeHead(400).end('{}');
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise((resolve,reject)=>{server.once('error', reject);server.listen(0,'127.0.0.1',resolve)});
  // Only the internal test client has access to the random in-memory sessions.
  function call(role,path,data,extra={}) {
    return new Promise((resolve,reject)=>{
      const headers = {'Content-Type':'application/json', ...extra};
      if (tokens[role]) headers.Authorization = 'Bearer '+tokens[role];
      const req = request({hostname:'127.0.0.1', port:server.address().port, agent:false,
        method:data===undefined?'GET':'POST',path,headers}, res=>{
        let raw='';
        res.setEncoding('utf8');
        res.on('data',chunk=>raw+=chunk);
        res.on('end',()=>{try {resolve({status:res.statusCode,data:JSON.parse(raw)})}catch(e){reject(e)}});
      });
      req.on('error',reject);
      req.end(typeof data==='string'?data:JSON.stringify(data));
    });
  }
  function callback(refund=false, tamper=false) {
    const signed=event(refund);
    return call(null,'/api/payments/sifalo/webhook',signed.body+(tamper?' ':''),signed.headers);
  }
  async function close() {
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
  return { call, callback, calls, db, close };
}

if (import.meta.main) {
  const folder=mkdtempSync(join(tmpdir(),'cs-check-'));
  const file=join(folder,'fixture.sqlite');
  let app;
  try {
    app=await startReview(file);
    const catalog=await app.call('guest','/api/catalog/search',{text:'sameecado'});
    const checkout=await app.call('customer','/api/checkout',{orderId:'CS-1'});
    const paid=await app.call('customer','/pay/return?order_id=CS-1&sid=TEST-1');
    const webhook=await app.callback();
    const usage=await app.call('admin','/api/admin/usage');
    if ([catalog,checkout,paid,webhook,usage].some(r=>r.status!==200)) throw new Error('Review failed');
    await app.close(); app=null;
    app=await startReview(file);
    const replay=await app.callback();
    const rows=app.db.prepare('SELECT order_id,cents FROM review_journal').all();
    if(replay.status!==200 || rows.length!==1 || rows[0].cents!==16200) throw new Error('Settlement check failed');
    console.log(JSON.stringify({mode:'Offline review', local:catalog.data, checkout:checkout.data,
      simulatedReturn:paid.data, webhook:webhook.data, journalAfterRestart:rows, usage:usage.data},null,2));
  } finally {
    await app?.close();
    rmSync(folder,{recursive:true,force:true});
  }
}
