// Entirely offline. Every transport records a request in memory and returns a synthetic response.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProductLink, sameProductLink } from './product-link.mjs';
import { createSearch } from './search.mjs';
import { openLedger, grantFreeAllowance, usage } from './storage.mjs';
import { createHandler } from './routes.mjs';

const staff = { scope:'team', userId:'buyer1', role:'buyer', allowed:true };
const sources = ['1688','yiwugo','alibaba','chinagoods'];
const cases = [
  ['1688','123','https://detail.1688.com/offer/123.html','http://detail.m.1688.com/offer/123.html'],
  ['yiwugo','456','https://en.yiwugo.com/product/detail/456.html','https://m.yiwugo.com/product/detail/456.html'],
  ['alibaba','789','https://www.alibaba.com/product-detail/Blue-shoes_789.html','https://m.alibaba.com/product/789/Shoes.html'],
  ['chinagoods','1839581857311690754','https://en.chinagoods.com/product/1839581857311690754','https://m.chinagoods.com/product/1839581857311690754']
];

function harness(t, { balance = {apify:50000,apish:10}, reply = () => [], ...options } = {}) {
  const db = openLedger();
  t.after(() => db.close());
  for (const [provider, units] of Object.entries(balance)) {
    grantFreeAllowance(db,{ provider, units, freeOnlyConfirmed:true, expiresAt:Date.now()+3600000 });
  }
  const sent = [];
  const search = createSearch(db, {
    local:async () => [], approvedMarkets:sources, authorize:() => true, enabled:true,
    apifyToken:'fixture-apify', apishKey:'fixture-apish', limit:2,
    photoOrigin:'https://static.invalid', resolvePhoto:() => 'https://static.invalid/approved/testimage.jpg',
    fetcher:async (url,init) => {
      const call = {url:new URL(url), init, body:init.body && JSON.parse(init.body)};
      sent.push(call);
      const answer = await reply(call);
      return answer instanceof Response ? answer : Response.json(answer);
    }, ...options
  });
  async function post(body, role = 'buyer', method = 'search') {
    const handler = createHandler({ db, search, readContext:() => ({ ...staff, role }) });
    return handler(new Request('https://preview.invalid/api/catalog/' + method, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
    }));
  }
  return { ...search, db, sent, post, reserved:provider => usage(db).budgets.find(x => x.provider === provider).reserved };
}

test('shared link parser preserves decimal IDs, recognizes mobile equivalents, and discards tracking', () => {
  for (const [market, productId, link, mobile] of cases) {
    const embellished = 'Share: ' + mobile + '?spm=a&token=secret#ref';
    const parsed = parseProductLink(embellished);
    assert.deepEqual(parsed,{ market, productId, key:market+'-'+productId, url:mobile.replace('http:','https:') });
    assert.ok(sameProductLink(link, embellished));
    assert.ok(sameProductLink(link,link.slice(8)));
  }
  assert.equal(sameProductLink(cases[0][2],cases[2][2].replace('789','123')),false);
  assert.equal(sameProductLink('https://m.alibaba.com/x/abc','https://m.alibaba.com/x/abc'),false);
});

test('host spoofing, embedded credentials, malformed IDs, mixed modes and market conflicts never trigger outbound work', async t => {
  let localCount = 0;
  const h = harness(t,{ allowLinkLookup:true, allowYiwugoText:true, local:() => { localCount++; return []; } });
  const valid = cases[0][2];
  for (const raw of [
    'https://detail.1688.com.evil.invalid/offer/123.html','https://user:pass@detail.1688.com/offer/123.html',
    'https://detail.1688.com:8443/offer/123.html','https://www.alibаba.com/product-detail/Shoes_123.html',
    'https://evil.invalid?url='+valid,valid+'?offerId=777',valid+' '+cases[1][2],
    'javascript:alert(1)','ftp://detail.1688.com/offer/123.html','https://detail.1688.com/a/%2e%2e/offer/123.html',
    'https://detail.1688.com/offer/12%2f3.html','http://127.0.0.1/product-detail/Shoes_123.html',
    'https://www.yiwugo.com\\@other.invalid/product/detail/123.html','//m.alibaba.com/product/789/Shoes.html'
  ]) {
    assert.equal(parseProductLink(raw),null,raw);
    for (const input of [{link:raw},{text:raw,market:'yiwugo'}]) {
      assert.equal((await h.post(input)).status,400,raw);
    }
  }
  for (const input of [{link:valid,text:'shoes'},{link:valid,imageRef:'shoe'},{link:valid,market:'alibaba'},
      {link:valid,allowLinkLookup:true},{text:'bags',markets:sources},{link:'bag'},{link:null},{}]) {
    assert.equal((await h.post(input)).status,400);
  }
  for (const raw of ['https://m.alibaba.com/x/abc?token=secret',valid.replace('123','123xyz'),valid.replace('123','0')]) {
    assert.equal((await h.lookup({text:raw},staff)).state,'request-quote');
  }
  assert.equal(localCount,0);
  assert.equal(h.sent.length,0);
});

test('link lookup selects only exact, approved products, never a similarly named item or internal SKU', async t => {
  const seen = [];
  const h = harness(t,{ allowLinkLookup:true, local:q => {
    seen.push(q);
    return [
      { id:'sku', marketLink:cases.find(([market]) => market === q.market)[2]+'?tracking=private' },
      { id:'bad', marketLink:cases[0][2].replace('123','100') },
      { id:q.productId, market:q.market }, { id:'wrong-market', market:'other', productId:q.productId }
    ];
  }});
  for (const [market,productId,link,mobile] of cases) {
    const response = await h.post({text:mobile+'?secret=123'},'guest');
    assert.deepEqual(await response.json(),{ state:'local', offers:[{id:'sku',marketLink:link}] });
    assert.deepEqual(seen.at(-1),{ kind:'link',market,productId,key:market+'-'+productId });
  }
  assert.equal(h.sent.length,0);
  const miss = harness(t,{ local:() => [{id:'123',market:'1688'}] });
  assert.equal((await miss.lookup({link:cases[0][2]},staff)).state,'local-only');
  assert.equal(miss.sent.length,0);
  const sizes = harness(t,{ local:q => q.text === '1/2 inch' ? [{id:'sizes',marketLink:'https://unknown.invalid/'}] : [] });
  assert.deepEqual((await sizes.lookup({text:'1/2 inch'},staff)).offers,[{id:'sizes'}]);
  assert.equal(sizes.sent.length,0);
});

test('only explicit staff opt-ins can add external calls, even if authorize returns true', async t => {
  const h = harness(t);
  await h.compare({text:'shoes',markets:sources},staff);
  await h.lookup({text:'shoes',market:'yiwugo'},staff);
  await h.lookup({link:cases[0][3]},staff);
  assert.equal(h.sent.length,0);
  const active = harness(t,{ allowCompare:true, allowLinkLookup:true, allowYiwugoText:true });
  for (const role of ['guest','customer',null,'visitor']) {
    const body = await (await active.post({imageRef:'photo',markets:sources},role,'compare')).json();
    assert.deepEqual(body,{kind:'photo',results:sources.map(market => ({market,state:'request-quote',offers:[]}))});
    assert.deepEqual(await (await active.post({link:cases[0][2]},role)).json(),{state:'request-quote',offers:[]});
  }
  assert.equal(active.sent.length,0);
  assert.deepEqual(usage(active.db).lifetimeCalls,[]);
});

test('API.SH product lookup uses a single exact numeric ID and an independent credit for each source', async t => {
  const h = harness(t,{ allowLinkLookup:true, reply:({url}) => url.pathname.includes('1688') ?
    { offer_id:'123', url:cases[0][2]+'?secret=yes', title:'Phone', currency:'CNY', price_range:[{min_quantity:2,price:4.5}],
      min_order_quantity:2, images:['https://untrusted.invalid/'], credits_used:1, cached:true } :
    { id:'789', title:'Shoes', url:cases[2][2], price:{currency:'USD',tiers:[{price:3,min_quantity:10}]},
      min_order:{quantity:5,unit:'piece'}, credits_used:1 }
  });
  for (const [i,field,amount] of [[0,'offer_id',4.5],[2,'id',3]]) {
    const [market,productId,link,mobile] = cases[i];
    const r = await h.lookup({link:mobile+'?session=secret'},staff);
    assert.equal(r.state,'review');
    assert.equal(r.kind,'link');
    assert.equal(r.market,market);
    assert.equal(r.provider,'apish');
    assert.equal(r.cached,false);
    assert.ok(Date.parse(r.checkedAt));
    assert.deepEqual(r.offers,[]);
    const item = r.leads[0];
    assert.equal(item.indicativeFrom,amount);
    assert.equal(item.minimum,i===0 ? 2 : 5);
    assert.equal(item.tierMinimum,i===0 ? 2 : 10);
    assert.equal(item.purchasable,false);
    assert.equal(item.marketLink,link);
    assert.doesNotMatch(JSON.stringify(r),/untrusted|secret|images/);
    assert.equal(h.sent.at(-1).url.href,'https://api.api.sh/'+market+'/v1/product?'+field+'='+productId);
    assert.equal(h.sent.at(-1).init.redirect,'error');
    assert.equal((await h.lookup({text:link},staff)).cached,true);
  }
  assert.equal(h.sent.length,2);
  assert.equal(h.reserved('apish'),2);
  assert.equal(h.reserved('apify'),0);
});

test('Yiwugo requests use the result cap or one canonical product path, with no other customer data', async t => {
  const h = harness(t,{ allowLinkLookup:true, allowYiwugoText:true, reply:()=>[
    {productName:'Ad',productId:'123',isAd:true},
    {productName:'Cup',productId:'456',priceMin:0.6,currency:'CNY',productUrl:cases[1][2],moq:10,moqUnit:'box',phone:'private'}
  ]});
  for (const input of [{text:' CUP ',market:'yiwugo'},{link:cases[1][3]+'?session=private'}]) {
    const result = await h.lookup(input,staff);
    const {url,body} = h.sent.at(-1);
    const cap = input.link ? 1 : 2;
    assert.equal(url.pathname,'/v2/actors/rel8ble~yiwugo-scraper/run-sync-get-dataset-items');
    assert.equal(url.searchParams.get('maxTotalChargeUsd'),(0.0008*cap).toFixed(6));
    assert.equal(url.searchParams.get('forcePermissionLevel'),'LIMITED_PERMISSIONS');
    assert.deepEqual(body,{ searchTerms:[input.link ? cases[1][2] : 'cup'], maxResultsPerSearch:cap, skipAds:true, scrapeDetails:false });
    assert.equal(result.leads.length,1);
    assert.equal(result.leads[0].unit,'box');
    assert.equal(result.leads[0].indicativeFrom,0.6);
    assert.doesNotMatch(JSON.stringify(result),/private/);
  }
  assert.equal(h.reserved('apify'),2400);
});

test('invalid comparisons and link fan-out are rejected before any local or provider work', async t => {
  let localCount = 0;
  const h = harness(t,{ allowCompare:true, local:() => {localCount++;return []} });
  for (const q of [
    {text:'bag'}, {text:'bag',markets:[]}, {text:'bag',markets:['1688','auto']},
    {text:'bag',markets:['1688','1688']}, {text:'bag',market:'1688',markets:sources},
    {text:'bag',imageRef:'x',markets:sources}, {link:cases[0][2],markets:sources},
    {text:cases[0][2],markets:sources}, {imageRef:'x',markets:sources,limit:500}
  ]) assert.equal((await h.post(q,'buyer','compare')).status,400);
  assert.equal(localCount,0);
  assert.equal(h.sent.length,0);
});

test('four-market photo sourcing preserves market attribution, isolates failures and coalesces repeats', async t => {
  const input = {imageRef:'sample',markets:sources};
  const h = harness(t,{ allowCompare:true, reply:({url})=>{
    if (url.pathname.includes('topapi')) return [{title:'Sandal',offerId:'123'}];
    if (url.pathname.includes('tubetext')) return new Response('private provider error',{status:500});
    if (url.pathname.includes('alibaba')) return {credits_used:1,products:[{title:'Sandal',id:'789'}]};
    return [{title:'Sandal',productId:cases[3][1],url:cases[3][2]}];
  }});
  const [a,b] = await Promise.all([h.compare(input,staff),h.compare(input,staff)]);
  assert.deepEqual(a,b);
  assert.deepEqual(a.results.map(row => row.market),sources);
  assert.deepEqual(a.results.map(row => row.state),['review','unavailable','review','review']);
  assert.deepEqual(a.results.map(row => row.provider),['apify','apify','apish','apify']);
  assert.equal(a.results.at(-1).leads[0].productId,cases[3][1]);
  assert.doesNotMatch(JSON.stringify(a),/private provider error|testimage/);
  const hot = await h.compare(input,staff);
  assert.ok(hot.results.every(row=>row.cached));
  assert.equal(h.sent.length,4);
  assert.equal(h.reserved('apify'),30500);
  assert.equal(h.reserved('apish'),1);
});

test('one denied image, one localized match, and exhausted Apify do not block an approved API.SH result', async t => {
  const auth = [];
  const h = harness(t,{ allowCompare:true, balance:{apify:400,apish:1},
    local:q => q.market === '1688' ? [{id:'approved'}] : [],
    authorize:q=>{ auth.push(q); return q.market !== 'yiwugo'; },
    reply:()=>({credits_used:1,products:[{id:'19',title:'Speaker'}]})
  });
  const input = {imageRef:'approved-photo',markets:sources};
  const report = await (await h.post(input,'admin','compare')).json();
  assert.deepEqual(report.results.map(row => row.state),['local','restricted','review','allowance-stop']);
  assert.equal(auth.length,3);
  assert.ok(auth.every(q=>q.comparing && q.limit===2 && q.ceiling>0));
  const shopper = await (await h.post(input,'guest','compare')).json();
  assert.deepEqual(shopper.results[0],{market:'1688',state:'local',offers:[{id:'approved'}]});
  assert.deepEqual(shopper.results.slice(1).map(x=>x.state),Array(3).fill('request-quote'));
  assert.equal(h.sent.length,1);
  assert.equal(h.reserved('apify'),0);
  assert.equal(h.reserved('apish'),1);
});

test('unsupported ChinaGoods text and ID modes, unapproved sources and unexpected charges stop cleanly', async t => {
  const h = harness(t,{ allowCompare:true, allowLinkLookup:true, approvedMarkets:['1688','alibaba','chinagoods'],
    reply:()=>({credits_used:2,items:[]}) });
  const {results} = await h.compare({text:'Boorsada',markets:sources},staff);
  assert.deepEqual(results.map(row=>row.state),['unavailable','source-off','allowance-stop','source-off']);
  assert.equal((await h.lookup({link:cases[3][2]},staff)).state,'source-off');
  assert.equal(h.sent.length,1);
});

test('never return mismatched IDs, rounded large IDs, hostile URLs or invalid-currency offers', async t => {
  const h = harness(t,{allowLinkLookup:true, reply:({url}) => {
    if (url.hostname=== 'api.api.sh') return {credits_used:1,offer_id:'222',title:'Different item'};
    return [
      {productId:Number(cases[3][1]),title:'Lossy'},
      {productId:'17',title:'Wrong source',url:'https://evil.invalid/offer/17.html'},
      {productId:'18',title:'Wrong product',url:cases[3][2]},
      {productId:'19',title:'Wrong currency',currency:'USD'},
      {productId:'20',title:'<Clean>\u202E',price:-99,images:['private'],url:'https://en.chinagoods.com/product/20?tracking=private'}
    ];
  }});
  assert.equal((await h.lookup({link:cases[0][2]},staff)).state,'no-match');
  const result = await h.lookup({market:'chinagoods',imageRef:'approved-photo'},staff);
  assert.equal(result.leads.length,1);
  assert.equal(result.leads[0].indicativeFrom,null);
  assert.equal(result.leads[0].title,'Clean');
  assert.doesNotMatch(JSON.stringify(result),/private|wrong|tracking/i);
});

test('consent and owner are checked before serving cached leads, including photo lookups', async t => {
  let allow = true;
  const h = harness(t,{authorize:()=>allow,reply:()=>[{title:'Watch',offerId:'123'}]});
  const input = {imageRef:'sample'};
  const first = await h.lookup(input,staff);
  assert.equal(first.state,'review');
  allow = false;
  assert.equal((await h.lookup(input,staff)).state,'restricted');
  allow = true;
  assert.equal((await h.lookup(input,{...staff,userId:'buyer2'})).cached,false);
  assert.equal(h.sent.length,2);
});
