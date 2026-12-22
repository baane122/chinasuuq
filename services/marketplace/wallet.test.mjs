import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLedger } from './storage.mjs';
import { createHandler } from './routes.mjs';
import { createSifalo } from './sifalo.mjs';

const origin = 'https://checkout.invalid';
const store = {orderId:'CS-W1', revision:'v1', owner:'customer-one', confirmed:true,
  lockedBasket:{ lines:[{unitCents:1250, quantity:12, min:5}], freightCents:2025 }};
const input = {orderId:store.orderId, method:'zaad', account:'631111111'};
const key = 'artificial-signing-key-for-unconnected-unit-tests';
const charge = '/api/checkout/wallet';
const poll = '/api/checkout/status';
const order = { orderId:store.orderId };
const json = {'content-type':'application/json'};
function fixture(t, file=':memory:') {
  const db = openLedger(file);
  t.after(()=>{ if (db.isOpen) db.close(); });
  const log = [], ctx = {scope:'own',allowed:true,role:'customer',userId:store.owner};
  const behavior = {
    locked:structuredClone(store),
    wallet:{code:'601',sid:'T1'},
    verify:{sid:'T1',txn_type:'DEBIT',order_id:store.orderId,payment_type:'WAAFI',
      status:'success',code:601,currency:'USD',amount:'182.25',account:'252631111111'}
  };
  const options = {staging:true,walletStaging:true,user:'review',key:'test-key',siteOrigin:origin,
    webhookSecret:'review-webhook',walletBindingSecret:key,
    fetcher:async (url, init)=>{
      const body = JSON.parse(init.body);
      log.push({body,url,redirect:init.redirect});
      if (body.gateway === 'checkout') return Response.json({key:'example',token:'example'});
      if (body.gateway) {
        if (behavior.timeout) throw new Error('Sensitive staging response should not be logged');
        return Response.json(behavior.wallet);
      }
      return Response.json(behavior.verify);
    }
  };
  const payments=createSifalo(db,options);
  const app=createHandler({db,payments,readContext:()=>ctx,lockedOrder:()=>behavior.locked});
  const call=async(path,data) => {
    const reply=await app(new Request(origin+path,{method:'POST',headers:json,body:JSON.stringify(data)}));
    return {status:reply.status,data:await reply.json()};
  };
  function event() {
    const stamp=String(Math.floor(Date.now()/1000));
    const raw=Buffer.from(JSON.stringify({...behavior.verify,event_id:'TEST'}));
    const hmac=createHmac('sha256',options.webhookSecret).update(stamp+'.').update(raw).digest('hex');
    return [raw,{'X-Sifalo-Timestamp':stamp,'X-Sifalo-Delivery-Id':'TEST','X-Sifalo-Signature':'v1='+hmac}];
  }
  return {db,call,options,ctx,behavior,log,payments,event};
}

test('native wallet checkout needs independent staging opt-in and account binding',async t=>{
  const {db,options,log}=fixture(t);
  for(const override of [{staging:false},{walletStaging:false},{walletBindingSecret:''},{walletBindingSecret:options.webhookSecret}]) {
    const gateway=createSifalo(db,{...options,...override});
    await assert.rejects(gateway.wallet(store,input),/disabled/);
  }
  await assert.rejects(createSifalo(db,options).wallet({...store,owner:null},input),/Missing wallet owner/);
  assert.equal(log.length,0);
});

test('HTTP declines foreign order, guest, unknown gateway, personal input and price or PIN fields',async t=>{
  const {call,ctx,log,behavior}=fixture(t);
  for(const bad of [{method:'card'},{method:'myBank'},{account:'63XXXXXXX'},{account:'621111111'},
    {account:631111111},{amount:'1'},{pin:'test'},{otp:'test'},{secret:'test'},{sid:'choice'},{method:'__proto__'}]) {
    assert.equal((await call(charge,{...input,...bad})).status,400);
  }
  ctx.userId=null;
  assert.equal((await call(charge,input)).status,403);
  ctx.userId='somebody-else';
  assert.equal((await call(charge,input)).status,404);
  assert.equal((await call(poll,order)).status,404);
  ctx.userId=store.owner;
  assert.equal((await call(charge,{...input,orderId:'other'})).status,404);
  behavior.locked.confirmed=false;
  assert.equal((await call(charge,input)).status,400);
  behavior.locked.confirmed=true;
  behavior.locked.lockedBasket.lines[0].quantity=11;
  assert.equal((await call(charge,input)).status,400);
  behavior.locked.lockedBasket.lines[0].quantity=160;
  assert.equal((await call(charge,input)).status,400);
  assert.equal(log.length,0);
});

test('all buyer wallet labels map to the correct staging gateway, wallet ID and merchant verify type',async t=>{
  for(const [method,account,gateway,paymentType,normalized] of [
    ['zaad','631111111','waafi','WAAFI','252631111111'],
    ['evc','611111111','waafi','WAAFI','252611111111'],
    ['sahal','252631111111','waafi','WAAFI','252631111111'],
    ['waafi','252611111111','waafi','WAAFI','252611111111'],
    ['edahab','621111111','edahab','EDAHAB','252621111111'],
    ['premier','00252621111111','pbwallet','PREMIER WALLET','00252621111111']
  ]) {
    const {db,call,log,behavior}=fixture(t);
    Object.assign(behavior.verify,{account:normalized,payment_type:paymentType});
    const result=await call(charge,{...order,method,account});
    assert.deepEqual(result,{status:200,data:{state:'paid'}});
    assert.deepEqual(log.map(x=>x.url),['https://spay-api.sifalo.net/gateway/','https://spay-api.sifalo.net/gateway/v2/verify.php']);
    assert.ok(log.every(x=>x.redirect==='error'));
    assert.deepEqual(log[0].body,{gateway,account:normalized,amount:'182.25',currency:'USD',order_id:order.orderId});
    assert.deepEqual(log[1].body,{sid:'T1'});
    for (const table of ['wallet_intents','checkout','payment_events']) {
      assert.ok(!JSON.stringify(db.prepare('SELECT * FROM '+table).all()).includes(normalized));
    }
  }
});

test('a pending charge waits for approval and never starts another wallet or hosted session',async t=>{
  const {call,db,behavior,log}=fixture(t);
  behavior.wallet.code=603;
  behavior.verify.status='pending';behavior.verify.code=603;
  assert.equal((await call(charge,input)).data.state,'pending');
  assert.equal((await call(charge,input)).data.state,'pending');
  assert.equal((await call('/api/checkout',order)).data.state,'review');
  assert.equal((await call(charge,{...input,account:'632222222'})).data.state,'review');
  assert.equal((await call(poll,order)).data.state,'pending');
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,0);
  behavior.verify.status='success';behavior.verify.code=601;
  assert.equal((await call(poll,order)).data.state,'paid');
  assert.equal((await call(poll,order)).data.state,'paid');
  assert.equal(log.filter(c=>c.body.gateway).length,1);
  assert.ok(log.slice(1).every(c=>c.body.sid==='T1'));
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,1);
});

test('first writer owns the payment channel and reservation across workers and simultaneous taps',async t=>{
  for(const walletFirst of [true,false]){
    const {db,options,payments,log}=fixture(t);
    const second=createSifalo(db,options);
    const results=await Promise.all(walletFirst?
      [payments.wallet(store,input),second.begin(store),second.wallet(store,input)]:
      [payments.begin(store),second.wallet(store,input),payments.begin(store)]);
    assert.equal(log.filter(c=>c.body.gateway).length,1);
    assert.equal(log[0].body.gateway,walletFirst?'waafi':'checkout');
    assert.equal(results[1].state,'review');
    await assert.rejects(payments.wallet({...store,revision:'v2'},input),/Quote changed/);
  }
});

test('wallet receives one ledger entry across signed callbacks, polls and concurrent settlement',async t=>{
  const {payments,behavior,db,event,log}=fixture(t);
  behavior.wallet.code='603';
  await payments.wallet(store,input);
  const signed=event();
  await Promise.all([payments.webhook(...signed),payments.webhook(...signed),payments.walletStatus(store)]);
  assert.equal((await payments.walletStatus(store)).state,'paid');
  assert.equal((await payments.webhook(...signed)).changed,false);
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,1);
  assert.equal(log.filter(c=>c.body.gateway).length,1);
});

test('timeout is recovered by order ID after process restart without another charge',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'cs-nativepay-'));
  const filename=join(directory,'journal.sqlite');
  try {
    const first=fixture(t,filename);
    first.behavior.timeout=true;
    assert.deepEqual(await first.call(charge,input),{status:200,data:{state:'review'}});
    first.db.close();
    const second=fixture(t,filename);
    assert.equal((await second.call(charge,input)).data.state,'review');
    assert.equal((await second.call('/api/checkout',order)).data.state,'review');
    assert.equal((await second.call(poll,order)).data.state,'paid');
    assert.deepEqual(second.log.map(c=>c.body),[{order_id:'CS-W1'}]);
    second.db.close();
  } finally {rmSync(directory,{force:true,recursive:true});}
});

test('verified wallet, amount, type, debit, currency and SID all bind to the accepted order',async t=>{
  const {call,behavior,db,payments}=fixture(t);
  behavior.wallet.code=603;
  await call(charge,input);
  const good={...behavior.verify};
  for (const change of [{payment_type:'EDAHAB'},{account:'252611111111'},{account:undefined},{sid:'different'},
    {amount:'183.25'},{order_id:'other'},{txn_type:'REFUND'},{currency:'SLSH'},{code:605}]) {
    behavior.verify={...good,...change};
    assert.equal((await call(poll,order)).data.state,'review');
  }
  await assert.rejects(payments.verifyReturn({orderId:store.orderId,sid:'T1'}),/status route/);
  assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,0);
  behavior.verify=good;
  assert.equal((await call(poll,order)).data.state,'paid');
});

test('declines and insufficient balance stay unpaid and do not silently retry',async t=>{
  for (const [code,state] of [[600,'failed'],[604,'insufficient']]) {
    const {call,behavior,log,db}=fixture(t);
    behavior.wallet.code=String(code);
    behavior.verify.status='failed';behavior.verify.code=code;
    assert.equal((await call(charge,input)).data.state,state);
    assert.equal((await call(charge,input)).data.state,state);
    assert.equal(log.filter(c=>c.body.gateway).length,1);
    assert.equal(db.prepare('SELECT count(*) n FROM payment_events').get().n,0);
  }
});
