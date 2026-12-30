import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketClient } from '../../apps/mobile/src/lib/marketApi.ts';
import { config } from './marketplace-config.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { grantFreeAllowance, openLedger, usage } from './storage.mjs';

const key = 'example-fixture-token';
function listings(market, query) {
  const rows = Array.from({ length: market === '1688' ? 20 : 40 }, (_, i) => {
    const id = String(123456789000 + i);
    const common = { title: 'Canvas bag ' + i, image: 'https://cbu01.alicdn.com/img/' + id + '.jpg' };
    return market === '1688'
      ? { ...common, offer_id: id, url: 'https://detail.1688.com/offer/' + id + '.html', price: 12, currency: 'CNY' }
      : { ...common, product_id: id, url: 'https://www.alibaba.com/product-detail/bag_' + id + '.html',
          price: { min_price: 3, currency: 'USD' }, supplier: { country: 'CN', name: 'Bag Factory' }, min_order: '3 bags' };
  });
  return Response.json({ query, [market === '1688' ? 'products' : 'results']: rows, internal: key });
}

function fixture(t, { token = key, units = 1400, reply = listings } = {}) {
  const db = openLedger();
  t.after(() => db.close());
  if (units) grantFreeAllowance(db, {
    provider: 'dataguru', units, expiresAt: Date.now() + 3600000, freeOnlyConfirmed: true,
  });
  const calls = [];
  const service = createMarketplaceSearch(db, {
    ...config({
      CS_KEYWORD_PROVIDER: 'dataguru', DATAGURU_API_KEY: token, CS_MARKETS: '1688,alibaba',
      CS_IMAGE_MARKETS: '1688,alibaba', CS_SHARED_KEYWORDS: 'bags,shoes',
    }),
    fetcher: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), init, body });
      return reply(new URL(url).pathname.split('/')[3], body.query);
    },
  });
  const client = (scope) => createMarketClient('https://gateway.invalid', async (url, init) => {
    if (url.endsWith('/api/mobile/session')) return Response.json({ token: 'a'.repeat(48) });
    assert.equal(url, 'https://gateway.invalid/api/marketplace/search');
    const result = await service.search(JSON.parse(init.body), scope);
    assert.ok(!JSON.stringify(result).includes(key));
    return Response.json(result);
  });
  return { client, calls, reserved: () => usage(db).budgets[0].reserved };
}

test('DataGuru returns 20 mobile cards per selected source, one request for All, and reserves each source once', async t => {
  const { client, calls, reserved } = fixture(t);
  const [a, b] = await Promise.all([
    client('a').search({ text: 'boorsooyin', market: 'auto' }),
    client('b').search({ text: 'bags', market: '1688' }),
  ]);
  assert.equal(calls.length, 1);
  assert.equal(reserved(), 700);
  const domestic = a.sources.find(s => s.market === '1688');
  assert.deepEqual(domestic.items, b.sources[0].items);
  const international = (await client('a').search({ text: 'bags', market: 'alibaba' })).sources[0];
  assert.equal(calls.length, 2);
  assert.equal(reserved(), 1300);
  for (const [i, source] of [domestic, international].entries()) {
    const { url, init, body } = calls[i];
    assert.equal(url, 'https://api.dataguru.cc/api/v1/' + ['1688', 'alibaba'][i] + '/products/search');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), 'Api-Key ' + key);
    assert.equal(body.query, 'bags');
    assert.equal(body.limit, i ? 40 : 20);
    assert.ok(body.location);
    assert.equal(source.items.length, 20);
    assert.equal(source.items[0].currency, ['CNY', 'USD'][i]);
    assert.equal(source.items[0].indicativeFrom, [12, 3][i]);
    assert.ok(source.items[0].image && source.items[0].url);
  }
  const combined = await client('c').search({ text:'bags', market:'auto' });
  assert.deepEqual(combined.sources.map(s => [s.market, s.items.length, s.cached]),
    [['1688', 20, true], ['alibaba', 20, true]]);
  assert.equal(calls.length,2);
  const stopped = await client('b').search({ text: 'shoes', market: '1688' });
  assert.equal(stopped.sources[0].state, 'allowance-stop');
  assert.equal(calls.length, 2);
});

test('Non-shared terms coalesce only within the same guest session', async t => {
  const { calls, client, reserved } = fixture(t);
  const input = { text: 'custom bag 912', market: '1688' };
  const a = client('guest-1');
  await Promise.all([a.search(input), a.search(input), client('guest-2').search(input)]);
  await a.search(input);
  assert.equal(calls.length, 2);
  assert.equal(reserved(), 1400);
});

test('Missing key or missing grant prevents provider calls', async t => {
  for (const options of [{ token: '' }, { units: 0 }]) {
    const { calls, client } = fixture(t, options);
    const result = await client('guest').search({ text: 'bags', market: '1688' });
    assert.equal(calls.length, 0);
    assert.equal(result.sources[0].items.length, 0);
  }
});

test('Provider rejection and malformed data expose no credentials and trigger no fallback charge', async t => {
  for (const reply of [
    () => Response.json({ error: key }, { status: 403 }),
    () => Response.json({ query: 'bags', products: { error: key } }),
  ]) {
    const { calls, client, reserved } = fixture(t, { reply });
    const { sources } = await client('guest').search({ text: 'bags', market: '1688' });
    assert.equal(sources[0].state, 'unavailable');
    assert.deepEqual(sources[0].items, []);
    assert.equal(calls.length, 1);
    assert.equal(reserved(), 700);
  }
});

test('Curated repeat searches share only de-duplicated approved links, with an independent image gate', async t => {
  const db = openLedger();
  t.after(() => db.close());
  const grant = { provider:'dataguru', units:700, expiresAt:Date.now()+3600000, freeOnlyConfirmed:true };
  assert.throws(() => grantFreeAllowance(db, { ...grant, units:1_000_001 }));
  assert.throws(() => grantFreeAllowance(db, { ...grant, freeOnlyConfirmed:false }));
  grantFreeAllowance(db, grant);
  assert.throws(() => grantFreeAllowance(db, grant));
  const row = { title:'Handbag', product_id:'10012345678', price:{ min_price:9, currency:'USD' },
    supplier:{name:'Factory',country:'CN'}, image:'https://s.alicdn.com/a.jpg',
    url:'https://www.alibaba.com/product-detail/handbag_10012345678.html?tracking=removed' };
  const settings = config({
    CS_PUBLIC_ORIGIN:'https://search.invalid', CS_KEYWORD_PROVIDER:'dataguru',
    DATAGURU_API_KEY:key, CS_MARKETS:'alibaba', CS_SHARED_KEYWORDS:'bags',
    APIFY_TOKEN:'unused', APISH_KEY:'unused',
  });
  let count = 0;
  const service = createMarketplaceSearch(db, { ...settings, fetcher:async (url, init) => {
    count++;
    assert.equal(url,'https://api.dataguru.cc/api/v1/alibaba/products/search');
    assert.ok(init.signal);
    return Response.json({query:'bags',results:[
      {...row, title:'Sponsored', sponsored:true},
      {...row, title:'Other origin',supplier:{country:'US'}},
      {...row, title:'Mismatch',product_id:'10012345679'},
      {...row, title:'Invalid URL',url:'https://fake.invalid/10012345678'},
      row, {...row,title:'Duplicate'},
    ]});
  }});
  const a = await service.search({text:'bags'},'one');
  assert.equal(a.sources.length,1);
  assert.equal(a.sources[0].items.length,1);
  const item = a.sources[0].items[0];
  assert.equal(item.image,null);
  assert.equal(item.url,row.url.split('?')[0]);
  item.title = 'changed locally';
  const b = await service.search({text:'BAGS',market:'alibaba'},'two');
  assert.equal(b.sources[0].cached,true);
  assert.equal(b.sources[0].items[0].title,row.title);
  for (const market of ['1688','chinagoods','yiwugo'])
    assert.equal((await service.search({text:'bags',market},'one')).sources[0].state,'source-off');
  assert.equal(count,1);
  assert.equal(usage(db).budgets[0].reserved,600);
});

test('The alternative API.SH keyword path works on a public origin without calling Apify or fanning out', async t => {
  assert.throws(() => config({CS_KEYWORD_PROVIDER:'unknown'}));
  assert.throws(() => config({CS_KEYWORD_PROVIDER:'dataguru',CS_APIFY_ONLY:'true'}));
  const db = openLedger();
  t.after(() => db.close());
  grantFreeAllowance(db,{provider:'apish',units:1,expiresAt:Date.now()+3600000,freeOnlyConfirmed:true});
  const requests = [];
  const service = createMarketplaceSearch(db, {
    ...config({ CS_KEYWORD_PROVIDER:'apish', CS_PUBLIC_ORIGIN:'https://shop.invalid',
      CS_MARKETS:'1688,alibaba', APISH_KEY:key, APIFY_TOKEN:'unused' }),
    fetcher:async (url,init) => {
      requests.push(url);
      assert.equal(init.headers['x-api-key'],key);
      const rows = (await listings('1688','bags').json()).products;
      return Response.json({ items:rows, credits_used:1 });
    },
  });
  const res = await service.search({text:'bags'},'guest');
  assert.equal(res.sources[0].items.length,20);
  assert.equal((await service.search({text:'shoes'},'guest')).sources[0].state,'allowance-stop');
  assert.deepEqual(requests,['https://api.api.sh/1688/v1/search?q=bags&relax=0&raw=0']);
});

function fullPage(t, provider, reply) {
  const db = openLedger();
  t.after(() => db.close());
  grantFreeAllowance(db, { provider, units: provider === 'apish' ? 2 : 1300,
    expiresAt: Date.now() + 3600000, freeOnlyConfirmed: true });
  const calls = [];
  const service = createMarketplaceSearch(db, {
    ...config({ CS_KEYWORD_PROVIDER: provider, CS_KEYWORD_FULL_PAGE: 'true', CS_MARKETS: '1688,alibaba',
      APISH_KEY: key, DATAGURU_API_KEY: key }),
    fetcher: async (url, init) => {
      const market = new URL(url).pathname.split('/')[provider === 'apish' ? 1 : 3];
      calls.push(market);
      return reply(market, init);
    },
  });
  const client = createMarketClient('https://gateway.invalid', async (url, init) => {
    if (url.endsWith('/api/mobile/session')) return Response.json({ token: 'b'.repeat(48) });
    return Response.json(await service.search(JSON.parse(init.body), 'shopper'));
  });
  return { calls, reserved: () => usage(db).budgets[0].reserved,
    search: async market => (await client.search({ market, text: 'bags' })).sources };
}

test('API.SH full pages combine 60 and 43 organic results without billing tab changes', async t => {
  const { calls, reserved, search } = fullPage(t, 'apish', market => {
    const domestic = market === '1688';
    const rows = Array.from({ length: domestic ? 60 : 48 }, (_, i) => {
      const id = String(123456789000 + i);
      return domestic
        ? { offer_id: id, title: 'Bag ' + i, url: 'https://detail.1688.com/offer/' + id + '.html', price: 9 }
        : { id, title: 'Bag ' + i, url: 'https://www.alibaba.com/product-detail/bag_' + id + '.html',
            supplier: { country: 'CN' }, price_min: 2, sponsored: i < 5 };
    });
    return Response.json({ credits_used: 1, [domestic ? 'items' : 'products']: rows });
  });
  assert.equal((await search('auto'))[0].items.length, 60);
  assert.equal(reserved(), 1);
  const [alibaba] = await search('alibaba');
  assert.equal(alibaba.items.length, 43);
  assert.ok(alibaba.items.every(item => Number(item.id) >= 123456789005));
  for (const market of ['1688', 'alibaba']) assert.equal((await search(market))[0].cached, true);
  assert.deepEqual((await search('auto')).map(s => [s.market, s.items.length, s.cached]),
    [['1688', 60, true], ['alibaba', 43, true]]);
  assert.deepEqual(calls, ['1688', 'alibaba']);
  assert.equal(reserved(), 2);

  const filtered = fullPage(t, 'apish', () => Response.json({ credits_used: 1, items: [
    { offer_id: '123456789000', title: 'Mismatch', url: 'https://detail.1688.com/offer/123456789001.html' },
    { offer_id: '123456789001', title: 'Valid', url: 'https://detail.1688.com/offer/123456789001.html' },
  ] }));
  assert.deepEqual((await filtered.search('1688'))[0].items.map(item => item.title), ['Valid']);
});

test('DataGuru full pages expose 20 and 40 results within the same two reservations', async t => {
  const { calls, reserved, search } = fullPage(t, 'dataguru', (market, init) => {
    const { query, limit } = JSON.parse(init.body);
    assert.equal(limit, market === '1688' ? 20 : 40);
    return listings(market, query);
  });
  assert.equal((await search('1688'))[0].items.length, 20);
  assert.equal(reserved(), 700);
  assert.equal((await search('alibaba'))[0].items.length, 40);
  assert.deepEqual((await search('auto')).map(s => [s.items.length, s.cached]), [[20, true], [40, true]]);
  assert.deepEqual(calls, ['1688', 'alibaba']);
  assert.equal(reserved(), 1300);
});

test('Mobile rejects oversized keyword, photo and product link responses', async () => {
  for (const [market, kind, size] of [
    ['1688', 'text', 61], ['alibaba', 'text', 49], ['1688', 'photo', 21], ['alibaba', 'link', 21],
  ]) {
    const items = Array.from({ length: size }, (_, i) => ({
      market, id: String(123456789000 + i), title: 'Bag ' + i, currency: market === '1688' ? 'CNY' : 'USD',
      url: null, image: null, minimum: null, indicativeFrom: null, seller: null,
    }));
    const client = createMarketClient('https://gateway.invalid', async url => Response.json(
      url.endsWith('/session') ? { token: 'c'.repeat(48) } : { kind, sources: [{ market, state: 'results', items }] },
    ));
    const input = kind === 'photo' ? { photo: 'data:image/jpeg;base64,/9j/AA==', consent: true }
      : { text: kind === 'link' ? 'https://www.alibaba.com/product-detail/bag_123456789000.html' : 'bags' };
    await assert.rejects(client.search({ market, ...input }), /invalid_response/);
  }
});
