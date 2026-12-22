// Web-standard server handler. Bind inside an authenticated Node service. No public listener is started.
import { usage } from './storage.mjs';

function json(status, body) {
  return Response.json(body, { status, headers: {
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff'
  } });
}

async function read(req, max = 4096) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      !req.body || Number(req.headers.get('content-length')) > max) throw new Error('Expected bounded JSON');
  const parts = [];
  let bytes = 0;
  for await (const chunk of req.body) {
    bytes += chunk.byteLength;
    if (bytes > max) throw new Error('Body too large');
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

async function payload(req, fields) {
  const value = JSON.parse((await read(req)).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(k => !fields.includes(k))) throw new Error('Invalid body');
  return value;
}

function publicResult(result) {
  return result.state === 'local' ? { offers:result.offers, state:'local' } :
    { offers:[], state:'request-quote' };
}

// Trusted hooks implement ownership, roles, CSRF protection and throttling.
// The signed callback is the only route that skips the application context.
export function createHandler({ db, search, payments, readContext, lockedOrder, queueRefund }) {
  return async function handle(req) {
    const url = new URL(req.url);
    const endpoint = req.method + ' ' + url.pathname;
    try {
      if (endpoint === 'POST /api/payments/sifalo/webhook') {
        const raw = await read(req, 32768);
        const result = await payments.webhook(raw, req.headers);
        if (result.state === 'refund-review') {
          if (typeof queueRefund !== 'function') return json(503, { error:'review_required' });
          const row = JSON.parse(raw.toString('utf8'));
          await queueRefund({ orderId: row.order_id, sid: row.sid, eventId: row.event_id });
        }
        return json(200, { acknowledged: true });
      }
      const ctx = await readContext(req);
      if (!ctx || !ctx.scope || ctx.allowed !== true) return json(403, { error:'forbidden' });

      if (endpoint === 'GET /api/admin/usage') {
        if (ctx.role !== 'admin') return json(403, {error:'forbidden'});
        return json(200, usage(db));
      }
      const compare = endpoint === 'POST /api/catalog/compare';
      if (compare || endpoint === 'POST /api/catalog/search') {
        const query = await payload(req, compare ? ['text','imageRef','markets'] : ['text','imageRef','link','market']);
        const staff = ctx.role === 'buyer' || ctx.role === 'admin';
        const scope = ctx.role === undefined ? { ...ctx, role:'guest' } : ctx;
        const result = compare ? await search.compare(query, scope) : await search.lookup(query, scope);
        if (staff) return json(200, result);
        if (compare) return json(200, { kind:result.kind, results:result.results.map(row => ({
          market:row.market, ...publicResult(row)
        })) });
        return json(200, publicResult(result));
      }
      const wallet = endpoint === 'POST /api/checkout/wallet';
      const poll = endpoint === 'POST /api/checkout/status';
      if (wallet || poll || endpoint === 'POST /api/checkout' || endpoint === 'GET /pay/return') {
        if (!ctx.userId) return json(403, { error:'forbidden' });
        const input = req.method === 'POST'
          ? await payload(req, wallet ? ['orderId','method','account'] : ['orderId']) : null;
        const orderId = input ? input.orderId : url.searchParams.get('order_id');
        if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return json(400,{ error:'invalid_reference' });
        const record = await lockedOrder(orderId, ctx);
        if (!record || record.orderId !== orderId || record.owner !== ctx.userId) return json(404,{ error:'unknown_order' });
        if (wallet || poll) {
          const result = wallet ? await payments.wallet(record, input) : await payments.walletStatus(record);
          return json(200, { state: result.state });
        }
        if (req.method === 'GET') {
          const result = await payments.verifyReturn({ orderId, sid:url.searchParams.get('sid') });
          return json(200, { state:result.state });
        }
        return json(200, await payments.begin(record));
      }
      return json(404, {error:'unavailable'});
    } catch {
      return json(400, {error:'request_not_confirmed'});
    }
  };
}
