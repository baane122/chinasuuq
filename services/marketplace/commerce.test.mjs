import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { priceBasket, parseUsd, formatUsd } from './quote.mjs';
import { openLedger, grantFreeAllowance, stopProvider, usage } from './storage.mjs';
import { createSifalo } from './sifalo.mjs';
import { createSearch } from './search.mjs';

function basket(unitCents = 15_000, extra = {}) {
  return { lines: [{ unitCents, quantity: 1 }], ...extra };
}
function dbFor(t) {
  const db = openLedger();
  t.after(() => db.close());
  return db;
}
function payFixture(t) {
  const db = dbFor(t), calls = [];
  const debit = { sid: 'T1', order_id: 'ORD-1', amount: '162.00', currency: 'USD', txn_type: 'DEBIT', status: 'success', code: 601 };
  const options = {
    staging: true, user: 'fixture-user', key: 'fixture-key', webhookSecret: 'fixture-webhook',
    siteOrigin: 'https://preview.invalid',
    fetcher: async (url, init) => {
      calls.push({ url, init });
      return Response.json(url.endsWith('verify.php') ? debit : { key: 'abc=+', token: '?&next=bad' });
    }
  };
  const order = { orderId: 'ORD-1', revision: 'R1', confirmed: true, lockedBasket: basket() };
  const refs = { orderId: 'ORD-1', sid: 'T1' };
  const gateway = createSifalo(db, options);
  function sign(overrides = {}, offset = 0) {
    const payload = { ...debit, event_id: 'EVT1', ...overrides };
    const stamp = String(Math.floor(Date.now() / 1000) + offset);
    const raw = Buffer.from(JSON.stringify(payload));
    const sig = createHmac('sha256', options.webhookSecret).update(stamp + '.').update(raw).digest('hex');
    return [raw, { 'X-Sifalo-Delivery-Id': payload.event_id, 'X-Sifalo-Timestamp': stamp, 'X-Sifalo-Signature': 'v1=' + sig }];
  }
  return { db, calls, debit, options, order, refs, gateway, sign };
}

test('merchandise minimum ignores extras, commissions exclude logistics', () => {
  const short = priceBasket(basket(14999, { freightCents: 5000 }));
  assert.equal(short.state, 'minimum');
  assert.equal(short.gapCents, 1);
  const complete = priceBasket({ lines: [{ unitCents: 6000, quantity: 2 }, { unitCents: 3000, quantity: 1 }],
    dutiesCents: 2000, freightCents: 5000, inspectionCents: 300, repackingCents: 200, consolidationCents: 100 });
  assert.equal(complete.feeCents, 1200);
  assert.equal(complete.totalCents, 23800);
});
test('whole-basket boundary rules and cent rounding', () => {
  for (const [amount, fee] of [[15000,1200],[15007,1201],[50000,4000],[50001,3000],[50025,3002],[199999,12000]]) {
    assert.equal(priceBasket(basket(amount)).feeCents, fee);
  }
  assert.equal(priceBasket(basket(200000)).state, 'quote-required');
  for (const negotiatedBps of [400,450,500]) assert.equal(priceBasket(basket(200000, { negotiatedBps })).feeCents, 20 * negotiatedBps);
  for (const negotiatedBps of [399,501,'400',NaN]) assert.throws(() => priceBasket(basket(200000,{negotiatedBps})));
});
test('invalid money, sub-MOQ and fractional amounts rejected', () => {
  for (const amount of ['12.345','6e3','12.',-1,' ','$9',NaN,Infinity]) assert.throws(() => parseUsd(amount));
  for (const amount of [0, -100, 1.2, NaN, Infinity, '100']) assert.throws(() => priceBasket(basket(amount)));
  assert.throws(() => priceBasket({lines:[{unitCents:100000,quantity:2,min:3}]}));
  assert.equal(formatUsd(parseUsd('201.1')), '201.10');
});

test('payment starts disabled and rejects invalid origin, unconfirmed or ineligible basket', async t => {
  const { db, options, order, gateway, calls } = payFixture(t);
  await assert.rejects(createSifalo(db).begin(order), /disabled/);
  await assert.rejects(createSifalo(db, { ...options, siteOrigin: 'http://bad.invalid' }).begin(order), /origin/);
  await assert.rejects(gateway.begin({...order,confirmed:false}), /confirmed/);
  await assert.rejects(gateway.begin({...order,lockedBasket:basket(14999)}), /minimum/);
  await assert.rejects(gateway.begin({...order,lockedBasket:basket(200000)}), /quote-required/);
  assert.equal(calls.length,0);
});
test('concurrent checkout produces one staging-only session with safe redirect and locked version', async t => {
  const { gateway, order, calls } = payFixture(t);
  const [a,b] = await Promise.all([gateway.begin(order), gateway.begin(order)]);
  assert.deepEqual(a,b);
  assert.deepEqual(await gateway.begin(order), a);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'https://spay-api.sifalo.net/gateway/');
  assert.equal(calls[0].init.redirect,'error');
  assert.deepEqual(JSON.parse(calls[0].init.body), { amount:'162.00', gateway:'checkout', currency:'USD',
    return_url:'https://preview.invalid/pay/return?order_id=ORD-1' });
  const url = new URL(a.redirect);
  assert.equal(url.origin,'https://pay.sifalo.net');
  assert.equal(url.searchParams.get('token'),'?&next=bad');
  assert.equal(url.searchParams.get('key'),'abc=+');
  assert.ok(!url.searchParams.has('next'));
  await assert.rejects(gateway.begin({...order,revision:'R2'}),/changed/);
});
test('uncertain checkout response stops retries and hides upstream errors', async t => {
  const { db, options, order } = payFixture(t);
  let calls = 0;
  const system = createSifalo(db,{...options,fetcher: async () => { calls++; throw new Error('private error'); }});
  await assert.rejects(system.begin(order), /^Error: Checkout requires reconciliation$/);
  assert.equal((await system.begin(order)).state,'review');
  assert.equal(calls,1);
});
test('order, amount, SID, currency, status and transaction type all independently checked', async t => {
  const { gateway, order, refs, debit, db } = payFixture(t);
  await gateway.begin(order);
  const correct = {...debit};
  for (const over of [{sid:'other'},{order_id:'other'},{currency:'SLSH'},{txn_type:'REFUND'},{amount:'162.01'},{amount:'162.001'}]) {
    Object.assign(debit,correct,over);
    await assert.rejects(gateway.verifyReturn(refs));
  }
  for (const [status,code,state] of [['success',603,'review'],['pending',601,'review'],['failed',600,'failed'],['pending',603,'pending']]) {
    Object.assign(debit,correct,{ status, code });
    assert.deepEqual(await gateway.verifyReturn({...refs,status:'success',code:601}),{state,changed:false});
  }
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,0);
});
test('webhook rejects tampering, wrong secret, event ID mismatch, old or future signatures', async t => {
  const { gateway, order, sign, calls } = payFixture(t);
  await gateway.begin(order);
  const [body,headers] = sign();
  for (const args of [sign({},-310),sign({},310),[Buffer.concat([body,Buffer.from(' ')]),headers],
    [body,{ ...headers,'X-Sifalo-Delivery-Id':'bad' }],[body,{...headers,'X-Sifalo-Signature':'v1='+'0'.repeat(64)}]]) {
    await assert.rejects(gateway.webhook(...args),/Invalid webhook/);
  }
  assert.equal(calls.length,1);
});
test('concurrent verified webhook and redirect settle once, subsequent delivery is safe, refunds flagged', async t => {
  const { gateway, order, sign, refs, db, calls } = payFixture(t);
  await gateway.begin(order);
  const event = sign();
  const results = await Promise.all([gateway.webhook(...event), gateway.verifyReturn(refs)]);
  assert.equal(results.filter(r => r.changed).length, 1);
  assert.equal((await gateway.webhook(...event)).changed,false);
  assert.equal((await gateway.verifyReturn(refs)).changed,false);
  assert.equal((await gateway.begin(order)).state,'paid');
  assert.equal((await gateway.webhook(...sign({txn_type:'REFUND',event_id:'EVT2',status:'refunded',code:605}))).state,'refund-review');
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,1);
  assert.ok(calls.slice(1).every(c=>c.url==='https://spay-api.sifalo.net/gateway/v2/verify.php'));
  await assert.rejects(gateway.verifyReturn({...refs,sid:'T2'}),/Duplicate/);
});
test('one SID cannot settle a second order', async t => {
  const { gateway, order, refs, debit } = payFixture(t);
  await gateway.begin(order);
  await gateway.verifyReturn(refs);
  debit.order_id = 'ORD-2';
  await gateway.begin({...order,orderId:'ORD-2'});
  await assert.rejects(gateway.verifyReturn({...refs,orderId:'ORD-2'}),/already assigned/);
});

const scope = { scope: 'team-one' };
const grant = (db, provider = 'apify', units = 50000, life = 3600000) =>
  grantFreeAllowance(db, {provider, units, expiresAt: Date.now() + life, freeOnlyConfirmed:true});
function sourcing(db, overrides = {}) {
  const calls = [];
  const options = { local: async () => [], enabled:true, authorize: async () => true,
    approvedMarkets:['1688','alibaba','yiwugo','chinagoods'], apifyToken:'test-apify', apishKey:'test-apish',
    photoOrigin:'https://static.invalid', resolvePhoto: async () => 'https://static.invalid/approved/sample-photo.jpg?sig=sample',
    fetcher:async (url,init) => {
      calls.push({url,init});
      const item = { offerId:'1000', title:'<Jacket>',price:20,currency:'CNY',account:'private',minOrderQuantity:10 };
      return Response.json([item,item]);
    },...overrides };
  return { ...createSearch(db,options), options,calls };
}

test('local-first serving, disabled and unauthorized controls never send a request', async t => {
  const db = dbFor(t);
  grant(db);
  for (const [overrides,state] of [[{local:async () => [{id:'1'}]},'local'],[{enabled:false},'local-only'],
    [{authorize:async () => false},'restricted'],[{approvedMarkets:[]},'source-off'],[{apifyToken:''},'source-off'],
    [{resolvePhoto:async () => 'https://other.invalid/approved/catalog-00.jpg'},'restricted']]) {
    const {lookup,calls}=sourcing(db,overrides);
    assert.equal((await lookup({imageRef:'item-1'},scope)).state,state);
    assert.equal(calls.length,0);
  }
  assert.equal(usage(db).budgets[0].reserved,0);
});
test('reserve before sending, refuse overspend, share concurrent requests and isolate caches', async t => {
  const db=dbFor(t), {lookup,calls}=sourcing(db);
  const req={imageRef:'item-1'};
  assert.equal((await lookup(req,scope)).state,'allowance-stop');
  grant(db,'apify',4000);
  const [a,b]=await Promise.all([lookup(req,scope),lookup(req,scope)]);
  assert.deepEqual(a,b);
  assert.deepEqual(a.offers,[]);
  assert.equal(a.leads.length,1);
  assert.equal(a.leads[0].purchasable,false);
  assert.equal(a.leads[0].title,'Jacket');
  assert.ok(!JSON.stringify(a).includes('private'));
  assert.equal(calls.length,1);
  a.leads[0].title='changed';
  assert.equal((await lookup(req,scope)).leads[0].title,'Jacket');
  await lookup(req,{scope:'team-two'});
  assert.equal(calls.length,2);
  assert.equal((await lookup({imageRef:'item-2'},scope)).state,'allowance-stop');
  const url=new URL(calls[0].url), body=JSON.parse(calls[0].init.body);
  assert.equal(url.searchParams.get('maxTotalChargeUsd'),'0.002000');
  assert.equal(url.searchParams.get('restartOnError'),'false');
  assert.equal(body.includeDetails,false);
  assert.equal(body.maxResultsPerImage,10);
  assert.equal(usage(db).budgets[0].reserved,4000);
});
test('hard grant ceilings, no reset in current period, shutdown and expiry buffer', async t => {
  const db=dbFor(t), {lookup,calls}=sourcing(db);
  assert.throws(()=>grant(db,'apify',5000001));
  assert.throws(()=>grant(db,'apish',1001));
  grant(db);
  grant(db,'apish',50,20000);
  assert.throws(()=>grant(db));
  stopProvider(db,'apify');
  for (const x of [{imageRef:'item-1'},{text:'backpack'}]) assert.equal((await lookup(x,scope)).state,'allowance-stop');
  assert.equal(calls.length,0);
});
test('timeouts stay reserved and have a cooldown', async t => {
  const db=dbFor(t);
  grant(db);
  let attempts=0;
  const {lookup}=sourcing(db,{fetcher:async()=>{attempts++;throw new Error('internal error')}});
  for(let i=0;i<3;i++) assert.equal((await lookup({imageRef:'item-1'},scope)).state,'unavailable');
  assert.equal(usage(db).budgets[0].reserved,2000);
  assert.equal(attempts,1);
});
test('explicit Yiwu providers meter one source only and discard weak matches', async t => {
  const db=dbFor(t);
  grant(db);
  const {lookup}=sourcing(db,{fetcher:async(url,init)=>{
    const body=JSON.parse(init.body);
    if(url.includes('tubetext~')){
      assert.deepEqual(body.sources,['yiwugo']);
      return Response.json([{title:'Watch',url:'https://en.yiwugo.com/product/detail/123.html',priceCNY:4.3},
        {title:'Shoes',url:'https://en.yiwugo.com/product/detail/456.html',status:'weak_match'}]);
    }
    assert.match(url,/piotrv1001~chinagoods/);
    return Response.json([{title:'Mug',productId:'999',price:1.5}]);
  }});
  for(const market of ['yiwugo','chinagoods']){
    const result=await lookup({imageRef:'item-1',market},scope);
    assert.equal(result.leads.length,1);
    assert.equal(result.leads[0].market,market);
  }
  assert.equal(usage(db).budgets[0].reserved,30100);
});
test('API.SH exact terms and Alibaba photos, stop on unexpected credit use', async t => {
  const db=dbFor(t);
  grant(db,'apish',10);
  const {lookup}=sourcing(db,{fetcher:async(url,init)=>{
    assert.equal(init.headers['x-api-key'],'test-apish');
    if(url.includes('1688/v1/search')){
      assert.match(url,/q=bag&relax=0/);
      return Response.json({credits_used:1,items:[{title:'Bag',offer_id:'21',price:8}]});
    }
    if(url.includes('alibaba/v1/image-search'))return Response.json({credits_used:1,products:[{title:'Bag',id:'23',price_min:3}]});
    return Response.json({credits_used:2,products:[]});
  }});
  assert.equal((await lookup({text:'  BAG  '},scope)).leads[0].currency,'CNY');
  assert.equal((await lookup({market:'alibaba',imageRef:'photo'},scope)).leads[0].currency,'USD');
  assert.equal((await lookup({market:'alibaba',text:'phone'},scope)).state,'unavailable');
  assert.equal((await lookup({text:'car'},scope)).state,'allowance-stop');
});
test('persistent credit guard survives a server restart', async () => {
  const directory=mkdtempSync(join(tmpdir(),'cs-test-'));
  const file=join(directory,'ledger.sqlite');
  let db=openLedger(file);
  try {
    grant(db,'apify',2000);
    await sourcing(db).lookup({imageRef:'one'},scope);
    db.close();
    db=openLedger(file);
    assert.throws(()=>grant(db,'apify',2000));
    assert.equal((await sourcing(db).lookup({imageRef:'two'},scope)).state,'allowance-stop');
  } finally {db.close();rmSync(directory,{recursive:true,force:true});}
});
test('mission control result count changes the 1688 reservation and both actor limits', async t => {
  const db = dbFor(t);
  grant(db, 'apify', 200);
  assert.throws(() => sourcing(db, { limit: 21 }));
  const system = sourcing(db, { limit: 1 });
  await system.lookup({ imageRef:'item' }, scope);
  assert.equal(usage(db).budgets[0].reserved, 200);
  const body = JSON.parse(system.calls[0].init.body);
  assert.equal(body.maxItems, 1);
  assert.equal(body.maxResultsPerImage, 1);
});

import { createHandler } from './routes.mjs';

function client(path, body, headers = {}) {
  return new Request('https://preview.invalid' + path,
    body === undefined ? {} : { method:'POST', body:Buffer.isBuffer(body) ? body : JSON.stringify(body),
      headers: {'content-type':'application/json', ...headers} });
}

test('HTTP guest sees no supplier leads or admin usage, staff may review preliminary matches', async t => {
  const db = dbFor(t);
  grant(db);
  const search = sourcing(db);
  const ctx = { ...scope, allowed:true, role:'guest' };
  const handle = createHandler({ db, search, readContext:async()=>ctx });
  const path = '/api/catalog/search', body = { imageRef:'1' };
  const guest = await handle(client(path,body));
  assert.equal(guest.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(await guest.json(), { state:'request-quote', offers:[] });
  assert.equal((await handle(client('/api/admin/usage'))).status,403);
  ctx.role = 'buyer';
  const response = await handle(client(path,body));
  assert.equal((await response.json()).leads[0].title,'Jacket');
  ctx.role = 'admin';
  assert.equal((await handle(client('/api/admin/usage'))).status,200);
  assert.equal((await handle(client(path,{...body,manualToken:'invalid'}))).status,400);
});

test('checkout HTTP path enforces owner, permits only order ID and settles verified returns', async t => {
  const { gateway:payments, order, calls, sign } = payFixture(t);
  const ctx = { ...scope, allowed:true, role:'customer', userId:'someone-else' };
  const refunds=[];
  const handle = createHandler({ payments, readContext:async()=>ctx, lockedOrder:async()=>({...order,owner:'mine'}),
     queueRefund: async event=>refunds.push(event) });
  const path = '/api/checkout', body = {orderId:order.orderId};
  assert.equal((await handle(client(path,body))).status,404);
  ctx.userId='mine';
  assert.equal((await handle(client(path,{ ...body, amount:'1' }))).status,400);
  assert.equal(calls.length,0);
  const open = await handle(client(path,body));
  assert.equal((await open.json()).state,'open');
  const pay = await handle(client('/pay/return?order_id=ORD-1&sid=T1'));
  assert.deepEqual(await pay.json(),{ state:'paid' });
  ctx.allowed=false;
  const event = sign({txn_type:'REFUND',event_id:'EVT2',status:'refunded',code:605});
  const ack = await handle(client('/api/payments/sifalo/webhook', ...event));
  assert.equal(ack.status,200);
  assert.deepEqual(refunds,[{orderId:'ORD-1',sid:'T1',eventId:'EVT2'}]);
});
