import assert from 'node:assert/strict';
import test from 'node:test';
import { orderFields, tierFields } from './listing-fields.mjs';
import { config } from './marketplace-config.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { grantFreeAllowance, openLedger, usage } from './storage.mjs';
import { lookupDataGuru } from './dataguru.mjs';
import { lookupApish } from './apish.mjs';
import { lookupMobile } from './mobile-apify.mjs';

// Synthetic rows only. A displayed minimum is distinct from a price break or
// recent sales, even if all three happen to mention the same unit.
test('Order fields retain explicit counts, units and increments from mixed supplier schemas', () => {
  for (const [input, expected] of [
    [{min_order_quantity: 2, unit: '个'}, {minimum: 2, minimumUnit: '个'}],
    [{min_order: {quantity: 24, unit:'pairs'}, order_increment: 6},
      {minimum: 24, minimumUnit: 'pairs', orderIncrement: 6}],
    [{min_order: '1,000 pieces'}, {minimum: '1000 pieces'}],
    [{minOrder: '３０件起批'}, {minimum: '30 件'}],
    [{moqText: 'MOQ: 10 sets'}, {minimum: '10 sets'}],
    [{minOrder: '30 pieces (Min. Order)'}, {minimum: '30 pieces'}],
    [{minOrder: '最小起订量: 30件'}, {minimum: '30 件'}],
    [{minimumOrderQuantity: '18', moqText: '18 bags'}, {minimum: 18, minimumUnit: 'bags'}],
    [{moq: 1, moqUnit: 'pack'}, {minimum: 1, minimumUnit: 'pack'}],
  ]) assert.deepEqual(orderFields(input), expected);
});

test('Malformed or unknown values do not fabricate a purchasable minimum', () => {
  for (const raw of [null, false, -1, 0, 0.2, 1e9, '1.5 pcs', '-5kg','1e2','1,00','30 to 60 pieces',
    'Contact sales', '10<script>', '50 USD','2026 new','20 × 4', ['20'], {}, {quantity:12,unit:'¥'}])
    assert.deepEqual(orderFields({ min_order: raw }), {minimum: null});
  for (const row of [
    {sales_text:'100件', title:'12 boxes', price_range:[{min_quantity:10, price:1}]},
    {min_order:'10 pieces', order_increment:0}, {moq:20, moqText:'200 pcs'},
    {min_order_quantity:2, min_order:{quantity:200,unit:'pcs'}},
    {min_order:{quantity:1,unit:'carton'},price:{unit:'piece'}},
  ]) assert.deepEqual(orderFields(row), {minimum:null});
});

const domestic = 'https://detail.1688.com/offer/100002.html';
const foreign = 'https://www.alibaba.com/product-detail/bag_100001.html';
const tiers = [{min_quantity: 20, max_quantity: 999, price: 2}, {min_quantity: 1000, price: 1.75}];

test('API.SH keywords distinguish a bulk floor from the price at the supplier MOQ', async () => {
  const {items:[item]} = await lookupApish({
    market:'alibaba', kind:'text', keyword:true, needle:'bag', secret:'test-only',
    fetcher:async () => Response.json({credits_used:1, products:[{
      id:'100001', title:'Bag', url:foreign, min_order:'20 pieces', unit:'piece',
      price_min:1.75, price_max:2, currency:'USD', quantity_prices:tiers,
    }]}),
  });
  assert.equal(item.indicativeFrom,1.75);
  assert.equal(item.indicativeTo,2);
  assert.equal(item.minimum,'20 pieces');
  assert.equal(item.minimumUnit,'piece');
  assert.deepEqual(item.priceTiers, [{minQty:20,maxQty:999,price:2},{minQty:1000,maxQty:null,price:1.75}]);
});

test('Conflicting or malformed price breaks do not set a unit price ladder', () => {
  for (const bad of [
    [{min_quantity:2,price:4.5},{min_quantity:2,price:5.99}],
    [{min_quantity:2,max_quantity:7,price:4.5},{min_quantity:7,price:4}],
    [{min_quantity:4,max_quantity:2,price:4.5}],
    [{min_quantity:'3',price:4.5}], [{min_quantity:3,price:-5}],
    [{min_quantity:3,price:5,currency:'USD'}], [{min_quantity:3,price:20}],
    [{min_quantity:2,price:4,unit:'set'},{min_quantity:7,price:2,unit:'piece'}],
  ]) assert.deepEqual(tierFields(bad,'CNY',1,10), {});
});

test('Explicit API.SH link check uses one authorized guest credit per uncached item without an Apify fallback', async t => {
  const db = openLedger();
  t.after(() => db.close());
  const calls = [];
  const settings = config({CS_PUBLIC_ORIGIN:'https://test.invalid',CS_KEYWORD_PROVIDER:'apish',
    CS_MARKETS:'1688,alibaba',APISH_KEY:'fake',APIFY_TOKEN:'unused'});
  const service = createMarketplaceSearch(db,{...settings,fetcher:async (url, init) => {
    calls.push(url);
    assert.equal(init.headers['x-api-key'],'fake');
    const row = url.includes('1688') ? {
      offer_id:'100002',url:domestic,unit:'个',currency:'CNY',min_order_quantity:2,
      price_range:[{min_quantity:2,price:4.5},{min_quantity:2,price:5.99}],
    } : {id:'100001',url:foreign,price:{currency:'USD',tiers},min_order:{quantity:20,unit:'pieces'}};
    return Response.json({...row,title:'Bag',credits_used:1});
  }});
  const search = async (text, scope='a') => (await service.search({text},scope)).sources[0];
  assert.equal((await search(domestic)).state,'allowance-stop');
  assert.equal(calls.length,0);
  grantFreeAllowance(db,{provider:'apish',units:2,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true});
  const offer = (await search(domestic)).items[0];
  assert.equal(offer.minimum,2);
  assert.equal(offer.minimumUnit,'个');
  assert.equal(offer.indicativeTo,5.99);
  assert.equal(offer.priceTiers,undefined);
  assert.equal((await search(domestic)).cached,true);
  const crossBorder = (await search(foreign)).items[0];
  assert.equal(crossBorder.minimum,20);
  assert.equal(crossBorder.minimumUnit,'pieces');
  assert.equal(crossBorder.priceTiers[0].price,2);
  assert.equal((await search(domestic,'b')).state,'allowance-stop');
  assert.equal(usage(db).budgets[0].reserved,2);
  assert.deepEqual(calls,[
    'https://api.api.sh/1688/v1/product?offer_id=100002&fresh=1&raw=0',
    'https://api.api.sh/alibaba/v1/product?id=100001&fresh=1&raw=0',
  ]);
});

test('DataGuru price range and Apify text orders reach the mobile listing without raw fields', async () => {
  const base = {market:'alibaba',kind:'text',needle:'bags',limit:2,secret:'fake'};
  const {items:[item]} = await lookupDataGuru({...base,fetcher:async () => Response.json({
    query:'bags',results:[{product_id:'100001',title:'Bag',url:foreign,min_order:'1,000 pieces',
      supplier:{country:'CN'},price:{min_price:1.7,max_price:3,currency:'USD'}}],
  })});
  assert.equal(item.minimum,'1000 pieces');
  assert.equal(item.indicativeTo,3);
  const {items:[other]} = await lookupMobile({...base,fetcher:async () => Response.json([
    {productId:'100001',title:'Bag',url:foreign,moqText:'12 pairs',priceMin:1,currency:'USD'},
  ])});
  assert.equal(other.minimum,'12 pairs');
});

test('DataGuru search never pays for missing MOQs automatically, explicit links require a separate API.SH grant', async t => {
  const db = openLedger();
  t.after(() => db.close());
  const grant = (provider,units) => grantFreeAllowance(db,{
    provider,units,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true,
  });
  grant('dataguru',700);
  const calls = [];
  const setup = key => createMarketplaceSearch(db,{
    ...config({CS_PUBLIC_ORIGIN:'https://test.invalid', CS_KEYWORD_PROVIDER:'dataguru',
      CS_MARKETS:'1688,alibaba', APISH_KEY:key, DATAGURU_API_KEY:'fixture-dg', APIFY_TOKEN:'never-use'}),
    fetcher:async (href, init) => {
      const url = new URL(href);
      calls.push(url.hostname);
      if (url.hostname === 'api.dataguru.cc') {
        assert.equal(init.headers.Authorization,'Api-Key fixture-dg');
        return Response.json({query:'bag', products:[{title:'Bag',offer_id:'100002',url:domestic,
          price:5,currency:'CNY',sales_volume:'100件'}]});
      }
      assert.equal(url.hostname,'api.api.sh');
      assert.equal(init.headers['x-api-key'],'fixture-detail');
      const row = url.pathname === '/alibaba/v1/product'
        ? {id:'100001',url:foreign,min_order:{quantity:20,unit:'pieces'},price:{currency:'USD',tiers}}
        : {offer_id:'100002',url:domestic,min_order_quantity:3,unit:'件',currency:'CNY',
            price_range:[{min_quantity:3,price:5}]};
      return Response.json({...row,credits_used:1,title:'Bag'});
    },
  });
  const service = setup('fixture-detail');
  const { sources:[{ items:[listing] }] } = await service.search({text:'bag',market:'1688'},'g');
  assert.equal(listing.minimum,null);
  assert.deepEqual(calls,['api.dataguru.cc']);
  assert.equal((await service.search({text:listing.url},'g')).sources[0].state,'allowance-stop');
  grant('apish',2);
  assert.equal((await setup().search({text:listing.url},'g')).sources[0].state,'source-off');
  assert.deepEqual(calls,['api.dataguru.cc']);
  for (const [text, minimum] of [[listing.url,3],[foreign,20]]) {
    const [first, second] = await Promise.all([service.search({text},'g'),service.search({text},'g')]);
    assert.equal(first.sources[0].items[0].minimum,minimum);
    assert.deepEqual(first,second);
  }
  assert.deepEqual(calls,['api.dataguru.cc','api.api.sh','api.api.sh']);
  assert.deepEqual(Object.fromEntries(usage(db).budgets.map(b=>[b.provider,b.reserved])),{dataguru:700,apish:2});
});
