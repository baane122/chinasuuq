import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { freePlanAllowed, startReview } from './review.mjs';

const path = '/api/catalog/search';
const checkout = '/api/checkout';
const order = {orderId:'CS-1'};
const photo = {imageRef:'supplier-approved'};
const callback = '/pay/return?order_id=CS-1&sid=TEST-1';
const usage = '/api/admin/usage';
const free = () => ({provider:'apify',plan:'free',paidBalance:0,autoRecharge:false,allowOverage:false,
  hardStop:true,remaining:5000,cap:200,checkedAt:Date.now(),expiresAt:Date.now()+3600000});

async function fixture(t,plan) {
  const app=await startReview(':memory:',plan);
  t.after(()=>app.close());
  return app;
}

test('review uses first-party Somali text and image references, zero allowance by default', async t=>{
  const app=await fixture(t);
  for (const input of [{text:'sameecado'},{text:'Earbuds'},{imageRef:'earbuds'}]) {
    const result=await app.call('guest',path,input);
    assert.equal(result.data.state,'local');
    assert.equal(result.data.offers[0].cents,1250);
  }
  assert.equal((await app.call('guest',path,photo)).data.state,'request-quote');
  assert.equal((await app.call('buyer',path,photo)).data.state,'local-only');
  assert.deepEqual((await app.call('admin',usage)).data,{budgets:[],lifetimeCalls:[]});
  assert.deepEqual(app.calls,{sessions:0,verifications:0,searches:0});
});

test('guest link and comparison requests return only approved in-market catalog hits', async t=>{
  const app=await fixture(t,free());
  const hit=await app.call('guest',path,{link:'https://detail.m.1688.com/offer/123.html?sid=discarded'});
  assert.equal(hit.data.offers[0].id,'earbuds');
  const miss=await app.call('guest',path,{text:'https://m.alibaba.com/product/123/Shoes.html'});
  assert.deepEqual(miss.data,{state:'request-quote',offers:[]});
  const body={imageRef:'earbuds',markets:['yiwugo','1688','alibaba','chinagoods']};
  const report=await app.call('customer','/api/catalog/compare',body);
  assert.deepEqual(report.data.results.map(row=>row.state),['request-quote','local','request-quote','request-quote']);
  assert.equal(app.calls.searches,0);
});

test('review rejects role, origin, price, order owner and reference tampering', async t=>{
  const app=await fixture(t);
  assert.equal((await app.call('guest',usage)).status,403);
  assert.equal((await app.call(null,usage,undefined,{'X-Role':'admin'})).status,403);
  assert.equal((await app.call('customer',checkout,order,{origin:'https://invalid.invalid'})).status,403);
  assert.equal((await app.call('customer',checkout,{...order,amount:1})).status,400);
  assert.equal((await app.call('admin',checkout,order)).status,404);
  assert.equal((await app.call('customer',checkout,{orderId:'CS-2'})).status,404);
  assert.equal((await app.call('guest',checkout,order)).status,403);
  assert.equal((await app.callback(false,true)).status,400);
  assert.equal(app.calls.sessions,0);
});

test('checkout recomputes SKU, stock, MOQ, approval, subtotal, tier and accepted total before payment', async t=>{
  const app=await fixture(t);
  for (const sql of [
    'UPDATE review_skus SET cents=1500',
    'UPDATE review_skus SET cents=1250, inventory=11',
    'UPDATE review_skus SET inventory=50, minimum=13',
    'UPDATE review_skus SET minimum=5, permitted=0',
    'UPDATE review_skus SET permitted=1; UPDATE review_orders SET quantity=11,accepted_cents=14850',
    'UPDATE review_orders SET quantity=12,accepted_cents=15000',
    'UPDATE review_orders SET accepted_cents=16200,confirmed=0'
  ]) {
    app.db.exec(sql);
    const result=await app.call('customer',checkout,order);
    assert.ok(result.status>=400);
  }
  assert.equal(app.calls.sessions,0);
  app.db.exec('UPDATE review_orders SET confirmed=1');
  assert.deepEqual((await app.call('customer',checkout,order)).data,{state:'open',mode:'simulation'});
  assert.equal((await app.call('customer',callback+'&status=failed')).data.state,'paid');
  assert.equal(app.calls.verifications,1);
});

test('one transaction, duplicate webhooks and callback races, refunds and restarts remain idempotent', async t=>{
  const folder=mkdtempSync(join(tmpdir(),'cs-persist-'));
  const file=join(folder,'review.sqlite');
  let app=await startReview(file);
  t.after(async()=>{await app?.close();rmSync(folder,{recursive:true,force:true})});
  const openings=await Promise.all([1,2,3].map(()=>app.call('customer',checkout,order)));
  assert.ok(openings.every(r=>r.data.state==='open'));
  assert.equal(app.calls.sessions,1);
  assert.equal((await app.call('customer','/pay/return?order_id=CS-1&sid=unrecognized')).status,400);
  const results=await Promise.all([app.callback(),app.callback(),app.call('customer',callback)]);
  assert.ok(results.every(r=>r.status===200));
  await app.close(); app=null;
  app=await startReview(file);
  assert.equal((await app.call('customer',checkout,order)).data.state,'paid');
  assert.equal((await app.callback()).status,200);
  assert.equal((await app.call('customer',callback)).data.state,'paid');
  for(let i=0;i<2;i++) assert.equal((await app.callback(true)).status,200);
  assert.deepEqual(app.calls,{sessions:0,verifications:0,searches:0});
  assert.equal(app.db.prepare('SELECT count(*) n FROM review_refunds').get().n,1);
  assert.equal(app.db.prepare('SELECT count(*) n FROM payment_events').get().n,1);
  assert.equal(app.db.prepare('SELECT count(*) n FROM review_journal').get().n,1);
  assert.equal(app.db.prepare('SELECT cents FROM review_journal').get().cents,16200);
});

test('order amount mismatch at settlement rolls journal, delivery and paid state back atomically', async t=>{
  const app=await fixture(t);
  await app.call('customer',checkout,order);
  app.db.exec('UPDATE review_orders SET accepted_cents=9999');
  assert.equal((await app.callback()).status,400);
  assert.equal(app.db.prepare('SELECT state FROM checkout').get().state,'open');
  for (const table of ['deliveries','payment_events','review_journal'])
    assert.equal(app.db.prepare('SELECT count(*) n FROM '+table).get().n,0);
  app.db.exec('UPDATE review_orders SET accepted_cents=16200');
  assert.equal((await app.callback()).status,200);
  assert.equal(app.db.prepare('SELECT count(*) n FROM review_journal').get().n,1);
});

test('missing, paid, unlimited, overage, paid-credit and stale plan evidence all stop search',async t=>{
  const plan=free();
  assert.equal(freePlanAllowed(plan),true);
  assert.equal(freePlanAllowed(undefined),false);
  for(const key of Object.keys(plan)) assert.equal(freePlanAllowed({...plan,[key]:undefined}),false);
  for(const change of [{plan:'starter'},{plan:'unknown'},{provider:'other'},{paidBalance:1},
    {autoRecharge:true},{allowOverage:true},{hardStop:false},{remaining:0},{remaining:5000001},
    {cap:0},{cap:5001},{cap:Infinity},{cap:1.4},{checkedAt:Date.now()-300001},{expiresAt:Date.now()+50000}]) {
    assert.equal(freePlanAllowed({...plan,...change}),false);
  }
  const app=await fixture(t,{...plan,plan:'starter'});
  assert.equal((await app.call('buyer',path,photo)).data.state,'local-only');
  assert.equal(app.calls.searches,0);
});

test('least-spend fixture routes one approved buyer image only, deduplicates and stops when plan changes',async t=>{
  const plan=free();
  const app=await fixture(t,plan);
  await app.call('guest',path,photo);
  await app.call('buyer',path,{text:'sameecado'});
  await app.call('buyer',path,{imageRef:'unapproved'});
  await app.call('buyer',path,{...photo,market:'chinagoods'});
  assert.equal(app.calls.searches,0);
  const results=await Promise.all([1,2,3].map(()=>app.call('buyer',path,photo)));
  assert.ok(results.every(r=>r.data.leads[0].purchasable===false));
  assert.equal(app.calls.searches,1);
  const stats=(await app.call('admin',usage)).data;
  assert.equal(stats.budgets[0].reserved,200);
  assert.equal(stats.budgets[0].remaining,0);
  plan.plan='paid';
  assert.equal((await app.call('buyer',path,photo)).data.state,'restricted');
  assert.equal(app.calls.searches,1);
});

test('an allowance below one match cannot send even the fixture request',async t=>{
  const app=await fixture(t,{...free(),cap:199});
  assert.equal((await app.call('buyer',path,photo)).data.state,'allowance-stop');
  assert.equal(app.calls.searches,0);
});
