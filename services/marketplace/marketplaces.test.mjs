import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { openLedger, usage, grantFreeAllowance } from './storage.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { parseMarketplaceInput as parse, markets, BadSearch } from './marketplace-input.mjs';
import { startMarketplaceServer } from './marketplace-server.mjs';
import { photoVault } from './photo-vault.mjs';
import { config } from './marketplace-config.mjs';

const links = {
  '1688':'https://detail.1688.com/offer/1234567890.html?ref=private',
  alibaba:'https://www.alibaba.com/product-detail/blue-travel-bag_1234567890.html?ref=private',
  yiwugo:'https://en.yiwugo.com/product/detail/1234567890.html?ref=private',
  chinagoods:'https://en.chinagoods.com/product/bag_1999999999999999993?ref=private'
};
const idFor=market=>market==='chinagoods'?'1999999999999999993':'1234567890';
const approvals={apishKey:'fixture-ash',apifyToken:'fixture-apify',approvedMarkets:markets,photoMarkets:markets,approvedImages:markets};
function source(url) {
  const path=new URL(url).pathname;
  return path.includes('1688')?'1688':path.includes('chinagoods')?'chinagoods':
    path.includes('yiwu')?'yiwugo':'alibaba';
}
function answer(url) {
  const market=source(url);
  const id=idFor(market);
  const title='Test '+market;
  const image='https://cbu01.alicdn.com/a.jpg';
  if(url.startsWith('https://api.api.sh/')) {
    const row=market==='1688'?{offer_id:id,title,image}:{id,title};
    return Response.json({credits_used:1,...(url.includes('/product?')?row:
      market==='1688'?{items:[row]}:{products:[row]})});
  }
  const row=market==='1688'?{title,offerId:id,image}:market==='yiwugo'?
    {title,productId:id,urlEn:links.yiwugo}:{title,productId:id};
  return Response.json([row]);
}
function funded(t,apish=50,apify=1000000){
  const db=openLedger();
  t.after(()=>db.close());
  for(const [provider,units] of Object.entries({apish,apify})) if(units)
    grantFreeAllowance(db,{provider,units,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true});
  return db;
}
test('links use a single recognized host and exact ID, including 19-digit IDs',()=>{
  for(const market of markets)
    assert.deepEqual(parse({text:'Look at this '+links[market]+' now'}),{kind:'link',market,needle:idFor(market)});
  assert.equal(parse({text:'detail.1688.com/offer/123456.html'}).needle,'123456');
  assert.equal(parse({text:'https://m.1688.com/offer.html?offerId=123456'}).needle,'123456');
  assert.equal(parse({text:'https://en.chinagoods.com/product-detail/blue-bag/1234567890999.html'}).needle,'1234567890999');
  assert.equal(parse({text:'https://m.alibaba.com/product/123456789/Blue-Glass.html'}).needle,'123456789');
  assert.equal(parse({text:'  cabaayad  '}).needle,'abaya');
  assert.equal(parse({text:'  太阳能灯 '}).needle,'太阳能灯');
  for(const text of ['','x'.repeat(161),'http://127.0.0.1/offer/123456.html','https://1688.com.example.org/offer/123456.html',
    'fake1688.com/offer/123456.html','ftp://detail.1688.com/offer/123456.html','//detail.1688.com/offer/123456.html','https://detail.1688.com/a/%2e%2e/offer/123456.html','https://1688.com@external.test/offer/123456.html','https://qr.1688.com/s/shared',
    links.yiwugo+'&id=987654',links.yiwugo+' '+links.alibaba,'javascript:bad','https://www.alibaba.com/trade/search?q=abc'])
    assert.throws(()=>parse({text}),BadSearch);
  for(const input of [{market:'yiwugo',text:links.alibaba},{text:'cup',limit:100},{text:'cup',market:'other'},
    {text:'cup',photo:'bad',consent:true},{photo:'data:image/jpeg;base64,xyz'},{photo:'https://example.org',consent:true}])
    assert.throws(()=>parse(input),BadSearch);
});

test('zero accounts means no calls or invented offers, even when a search matches the sample shop',async t=>{
  const db=funded(t,0,0);let calls=0;
  const service=createMarketplaceSearch(db,{...config({}),fetcher:()=>{calls++}});
  for(const text of ['earbuds',links.yiwugo]){
    const response=await service.search({text},'guest');
    assert.ok(response.sources.every(s=>s.state==='source-off'&&!s.items.length));
  }
  assert.equal(calls,0);
  assert.deepEqual(usage(db),{budgets:[],lifetimeCalls:[]});
});

test('four text searches and four exact ID lookups, with time, source, budget and session isolation',async t=>{
  const db=funded(t);
  const urls=[];
  const service=createMarketplaceSearch(db,{...approvals,fetcher:async(url,init)=>{
    urls.push(url+' '+(init.body??''));return answer(url);
  }});
  const lookup=scope=>service.search({text:'cabaayad'},scope);
  const [r,dup]=await Promise.all([lookup('a'),lookup('a')]);
  assert.equal(urls.length,4);
  assert.ok(urls.every(u=>u.includes('abaya')));
  assert.deepEqual(r,dup);
  assert.deepEqual(r.sources.map(s=>s.items[0].market),markets);
  assert.ok(r.sources.every(s=>s.state==='results' && s.fetchedAt && !s.cached));
  assert.ok((await lookup('a')).sources.every(s=>s.cached));
  await lookup('b');
  assert.equal(urls.length,8);
  for(const market of markets){
    const {kind,sources}=await service.search({text:links[market]},'a');
    assert.equal(kind,'link');
    assert.equal(sources.length,1);
    assert.equal(sources[0].items[0].id,idFor(market));
    assert.equal(sources[0].market,market);
  }
  assert.equal(urls.length,12);
  assert.ok(urls.every(u=>!u.includes('private')));
  assert.equal(usage(db).budgets.find(b=>b.provider==='apish').reserved,6);
});

test('a rejected source never blocks other results. Disable unapproved images, stop on unknown API cost',async t=>{
  const db=funded(t);
  const service=createMarketplaceSearch(db,{...approvals,approvedImages:[],fetcher:async url=>{
    if(source(url)==='yiwugo') throw new Error('secret');
    if(source(url)==='alibaba') return Response.json({credits_used:9});
    return answer(url);
  }});
  const r=await service.search({text:'glass'},'a');
  assert.deepEqual(r.sources.map(s=>s.state),['results','unavailable','unavailable','results']);
  assert.equal(r.sources[0].items[0].image,null);
  assert.doesNotMatch(JSON.stringify(r),/secret|fixture|approved|credits/);
  assert.equal(usage(db).budgets.find(b=>b.provider==='apish').remaining,0);
  assert.equal((await service.search({text:'kettle',market:'1688'},'a')).sources[0].state,'allowance-stop');
});

test('unapproved source or unsupported photo service cannot consume a reservation',async t=>{
  const db=funded(t,1,0);
  let calls=0;
  const service=createMarketplaceSearch(db,{...approvals,approvedMarkets:['1688','alibaba','yiwugo'],fetcher:async u=>{calls++;return answer(u)}});
  const response=await service.search({text:'cup'},'guest');
  assert.deepEqual(response.sources.map(s=>s.state),['results','allowance-stop','allowance-stop','source-off']);
  assert.equal(service.availability()[0].photo,'photo-off');
  assert.equal(calls,1);
  assert.equal(usage(db).lifetimeCalls.length,1);
});

test('four photo searches share one sanitized photo, revoked immediately after all providers return',async t=>{
  const sharp=createRequire(import.meta.url)('sharp');
  const db=funded(t);
  const photos=photoVault('https://test.invalid');
  const jpeg=await sharp({create:{width:16,height:20,channels:3,background:'white'}})
    .withMetadata().jpeg().toBuffer();
  const input={photo:'data:image/jpeg;base64,'+jpeg.toString('base64'),consent:true};
  const paths=[];
  const service=createMarketplaceSearch(db,{...approvals,photos,fetcher:async (url,init)=>{
    const uri=init.body?JSON.parse(init.body).imageUrls[0]:new URL(url).searchParams.get('url');
    const path=new URL(uri).pathname;
    paths.push(path);
    const image=photos.get(path);
    assert.ok(image && !image.equals(jpeg));
    assert.equal((await sharp(image).metadata()).exif,undefined);
    return answer(url);
  }});
  await assert.rejects(service.search({...input,consent:false},'a'),BadSearch);
  assert.equal(paths.length,0);
  const result=await service.search(input,'a');
  assert.equal(result.kind,'photo');
  assert.deepEqual(result.sources.map(s=>s.state),markets.map(()=>'results'));
  assert.equal(paths.length,4);assert.equal(new Set(paths).size,1);
  assert.equal(photos.get(paths[0]),null);
  assert.doesNotMatch(JSON.stringify(result),/test.invalid|approved|base64|secret|fixture/);
  assert.doesNotMatch(JSON.stringify(usage(db)),/test.invalid|approved|base64/);
});

test('HTTP routes require guest cookie, same origin and bounded JSON. No admin API or rate limit bypass on reload',async t=>{
  const db=funded(t,0,0);
  const app=await startMarketplaceServer({db,settings:{},searchPage:'Search',reviewPage:'Review'});
  t.after(()=>app.close());
  const url=app.local+'/api/marketplace/search';
  const first=await fetch(app.local+'/search?lang=so');
  const cookie=first.headers.get('set-cookie').split(';')[0];
  const request=(overrides={},body={text:'cup'})=>fetch(url,{method:'POST',
    headers:{'content-type':'application/json',origin:app.local,cookie,...overrides},body:JSON.stringify(body)});
  assert.equal((await request({cookie:''})).status,403);
  assert.equal((await request({origin:'https://different.invalid'})).status,403);
  assert.equal((await request({}, {text:'cup',role:'admin'})).status,400);
  assert.equal((await request({}, {photo:'x'.repeat(1400001)})).status,400);
  assert.equal((await fetch(app.local+'/api/admin/usage')).status,404);
  for(let i=0;i<10;i++) assert.equal((await request()).status,200);
  const reload=await fetch(app.local+'/search',{headers:{cookie}});
  assert.equal(reload.headers.get('set-cookie').split(';')[0],cookie);
  assert.equal((await request()).status,429);
});

test('Expo client through private HTTP service into all 12 provider routes with synthetic responses', async t=>{
  const {createMarketClient}=await import('../../apps/mobile/src/lib/marketApi.ts');
  const db=funded(t);
  const sharp=createRequire(import.meta.url)('sharp');
  const photos=photoVault('https://test.invalid');
  const calls=[];
  const app=await startMarketplaceServer({db,settings:{...approvals,photos,fetcher:async (url)=>{
    calls.push(source(url));return answer(url);
  }}});
  t.after(()=>app.close());
  const mobile=createMarketClient('https://app.invalid', (url,options)=>{
    assert.equal(new URL(url).origin,'https://app.invalid');
    return fetch(app.local+new URL(url).pathname,options);
  });
  const jpeg=await sharp({create:{width:32,height:24,channels:3,background:'orange'}}).jpeg().toBuffer();
  const photo='data:image/jpeg;base64,'+jpeg.toString('base64');
  await assert.rejects(mobile.search({market:'auto',photo}),/invalid_photo/);
  assert.equal(calls.length,0);
  for(const query of [{market:'auto',text:'boorso'},{market:'auto',photo,consent:true}]) {
    const result=await mobile.search(query);
    assert.deepEqual(result.sources.map(s=>s.items[0]?.market),markets);
    assert.ok(result.sources.every(s=>s.state==='results'&&s.items[0].id===idFor(s.market)));
  }
  for(const market of markets){
    const result=await mobile.search({market:'auto',text:links[market]});
    assert.equal(result.kind,'link');
    assert.equal(result.sources.length,1);
    assert.equal(result.sources[0].items[0].market,market);
    assert.equal(result.sources[0].items[0].id,idFor(market));
  }
  assert.equal(calls.length,12);
  const filtered=await mobile.search({market:'yiwugo',text:'boorso'});
  assert.equal(filtered.sources.length,1);
  assert.equal(filtered.sources[0].cached,true);
  assert.equal(calls.length,12);
});
