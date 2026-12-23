import assert from 'node:assert/strict';
import test from 'node:test';
import { openLedger, grantFreeAllowance, usage } from './storage.mjs';
import { startMarketplaceServer } from './marketplace-server.mjs';

async function loopback(t,settings={}) {
  const db=openLedger();
  const app=await startMarketplaceServer({db,settings,searchPage:'<head></head>',reviewPage:'<head></head>'});
  t.after(async()=>{await app.close(); db.close()});
  const post=(path,headers={},body={})=>fetch(app.local+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  return {db,base:app.local,post};
}
const client={'x-chinasuuq-client':'mobile-v1'};
const session='/api/mobile/session', search='/api/marketplace/search', controls='/api/review/usage';
test('Native sessions cannot be issued from browser origins or reused as browser cookies',async t=>{
  const {post,base}=await loopback(t);
  for(const headers of [{},{...client,origin:base},{...client,cookie:'a=b'},{...client,'sec-fetch-site':'same-origin'}])
    assert.equal((await post(session,headers)).status,403);
  const {token}=await (await post(session,client)).json();
  const headers={...client,authorization:'Bearer '+token};
  assert.equal((await post(search,{...headers,origin:base},{text:'cup'})).status,403);
  assert.equal((await post(search,{cookie:'csguest='+token,origin:base},{text:'cup'})).status,403);
  const web=await fetch(base+'/search');
  const cookie=web.headers.get('set-cookie').split(';')[0];
  assert.equal((await post(search,{...client,authorization:'Bearer '+cookie.split('=')[1]},{text:'cup'})).status,403);
  const off=await (await post(search,headers,{text:'earbuds'})).json();
  assert.equal(off.sources.length,4);
  assert.ok(off.sources.every(s=>s.state==='source-off'&&!s.items.length));
  for(let i=0;i<11;i++)assert.equal((await post(search,headers,{text:'bag'})).status,200);
  assert.equal((await post(search,headers,{text:'bag'})).status,429);
});
test('Stop-only usage controls need the private review, guest cookie and same origin',async t=>{
  const {base,db,post}=await loopback(t);
  grantFreeAllowance(db,{provider:'apish',units:16,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true});
  const review=await fetch(base+'/review');
  const operator=/cs-review" content="([a-f0-9]+)"/.exec(await review.text())[1];
  const headers={origin:base,cookie:review.headers.get('set-cookie').split(';')[0],'x-cs-review':operator};
  assert.ok(!(await (await fetch(base+'/search')).text()).includes(operator));
  for (const key of Object.keys(headers)) assert.equal((await post(controls,{...headers,[key]:'invalid'},{action:'stop',provider:'apish'})).status,403);
  assert.equal((await post(controls,headers,{action:'grant',provider:'apish'})).status,400);
  const read=await (await post(controls,headers,{action:'read'})).json();
  assert.equal(read.budgets[0].remaining,16);
  assert.equal(read.availability.length,4);
  assert.equal((await post(controls,headers,{action:'stop',provider:'apish'})).status,200);
  assert.equal(usage(db).budgets[0].remaining,0);
});

test('Private staff bridge fails closed, even through forwarded hosts, and never raises an allowance', async t=>{
  const controlToken='b'.repeat(64);
  const internal='/internal/usage', headers={'x-cs-operator':controlToken};
  const off=await loopback(t);
  assert.equal((await off.post(internal,headers,{action:'read'})).status,404);
  const {post,db}=await loopback(t,{controlToken,origin:'https://search.test'});
  grantFreeAllowance(db,{provider:'apify',units:200,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true});
  for(const extra of [{origin:'https://search.test'},{'x-forwarded-for':'127.0.0.1'},{'x-cs-operator':'e'.repeat(64)},{cookie:'csguest=1'}])
    assert.equal((await post(internal,{...headers,...extra},{action:'stop',provider:'apify'})).status,404);
  assert.equal((await post(internal,headers,{action:'grant',provider:'apify'})).status,400);
  const read=await (await post(internal,headers,{action:'read'})).json();
  assert.equal(read.budgets[0].remaining,200);
  assert.equal(read.availability.length,4);
  assert.ok(!JSON.stringify(read).includes(controlToken));
  assert.equal((await post(internal,headers,{action:'stop',provider:'apify'})).status,200);
  assert.equal(usage(db).budgets[0].remaining,0);
});
