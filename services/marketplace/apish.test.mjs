import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupApish } from './apish.mjs';

const first = { offer_id: '123', title: '杯子', price: 6, currency: 'CNY',
  url: 'https://detail.1688.com/offer/123.html', image: 'https://cbu01.alicdn.com/img/sample.jpg',
  shop: { name: 'Sample seller' }, min_order_quantity: 5 };
const second = { id: '456', title: 'Tea cup', price_min: 1.4, min_order: '20 pieces', currency: 'USD',
  url: 'https://www.alibaba.com/product-detail/Tea-Cup_456.html', image: 'https://s.alicdn.com/@sc04/sample.jpg',
  supplier: { name: 'Sample supplier', country: 'CN' } };
const needle = 'https://images.invalid/approved/sample-photo.jpg?sig=x%2By&expires=123';

function fixture(payload, options = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: new URL(url), init });
    return Response.json({ credits_used: 1, ...payload });
  };
  return {
    calls,
    lookup: () => lookupApish({ market: '1688', kind: 'text', needle: 'cup', secret: 'fixture-key',
      fetcher, ...options })
  };
}

test('1688 sends an exact keyword query and returns distinct, non-sponsored, limited records', async () => {
  const query = '茶杯 &raw=1';
  const stamp = '2026-12-22T10:00:00.000Z';
  const { lookup, calls } = fixture({
    items: [{ ...first, sponsored: true, offer_id: '1' }, { ...first, title: '<杯子>', raw: 'hidden' },
      { ...first, title: 'Duplicate' }, { ...first, offer_id: 124 }, { ...first, offer_id: 125 }],
    cached: false, fetched_at: stamp
  }, { needle: query, limit: 2 });
  const result = await lookup();
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url.origin + url.pathname, 'https://api.api.sh/1688/v1/search');
  assert.deepEqual(Object.fromEntries(url.searchParams), { q: query, relax: '0', fresh: '1', raw: '0' });
  assert.equal(init.method, 'GET');
  assert.equal(init.headers['x-api-key'], 'fixture-key');
  assert.equal(init.redirect, 'error');
  assert.equal(init.cache, 'no-store');
  assert.deepEqual(result.items.map(row => row.id), ['123', '124']);
  assert.deepEqual(result.items[0], { id: '123', title: '杯子', url: first.url, image: first.image,
    currency: 'CNY', indicativeFrom: 6, minimum: 5, seller: 'Sample seller' });
  assert.equal(result.items[1].url, null);
  assert.equal(result.creditsUsed, 1);
  assert.equal(result.cached, false);
  assert.equal(result.fetchedAt, stamp);
});

test('Alibaba keyword and signed photo queries keep the expected fields and currency', async () => {
  for (const kind of ['text', 'photo']) {
    const { lookup, calls } = fixture({
      products: [{ ...second, supplier: { country: 'VN' } }, { ...second, url: second.url + '?tracking=private' }]
    }, { market: 'alibaba', kind, needle: kind === 'photo' ? needle : 'tea cup' });
    const result = await lookup();
    assert.deepEqual(result.items, [{ id: '456', title: 'Tea cup', image: second.image, url: second.url,
      currency: 'USD', indicativeFrom: 1.4, minimum: '20 pieces', seller: 'Sample supplier' }]);
    const { url } = calls[0];
    assert.equal(url.pathname, kind === 'photo' ? '/alibaba/v1/image-search' : '/alibaba/v1/search');
    assert.deepEqual(Object.fromEntries(url.searchParams), kind === 'photo'
      ? { url: needle, fresh: '1', raw: '0' } : { q: 'tea cup', country: 'CN', fresh: '1', raw: '0' });
  }
});

test('link mode queries the exact offer and parses each marketplace’s detail and quantity tiers', async () => {
  const tiers = [{ price: 9, min_quantity: 20 }, { price: 6, min_quantity: 100 }];
  for (const [market, key, id, payload, expected] of [
    ['1688', 'offer_id', '123', { ...first, price: undefined, image: undefined, images: [first.image],
      price_range: tiers, shop: { company: 'Seller' } }, { image: first.image, minimum: 5, seller: 'Seller' }],
    ['alibaba', 'id', '456', { ...second, price_min: undefined, image: undefined, images: [second.image],
      price: { currency: 'USD', tiers }, min_order: { quantity: 20, unit: 'pieces' } },
      { image: second.image, minimum: 20, minimumUnit: 'pieces', seller: 'Sample supplier' }]
  ]) {
    const options = { market, kind: 'link', needle: id };
    const { lookup, calls } = fixture(payload, options);
    const { items } = await lookup();
    assert.equal(calls[0].url.pathname, '/' + market + '/v1/product');
    assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), { [key]: id, fresh: '1', raw: '0' });
    assert.deepEqual(items, [{ id, title: payload.title, url: payload.url, currency: payload.currency,
      indicativeFrom: 6, indicativeTo: 9, priceTiers: [
        { minQty: 20, maxQty: 99, price: 9 }, { minQty: 100, maxQty: null, price: 6 }
      ], ...expected }]);
    await assert.rejects(fixture(payload, { ...options, needle: '789' }).lookup(), /Unexpected marketplace/);
  }
});

test('malformed or unrelated links, missing prices and unapproved photo domains yield no substitute values', async () => {
  for (const [url, image] of [
    ['https://www.alibaba.com.invalid/product-detail/Tea-Cup_456.html', 'http://s.alicdn.com/abc.jpg'],
    ['https://www.alibaba.com/product-detail/Tea-Cup_1456.html', 'https://s.alicdn.com.invalid/file.jpg'],
    ['https://user@www.alibaba.com/product-detail/Tea-Cup_456.html', 'javascript:alert(1)']
  ]) {
    const { items } = await fixture({ products: [{ ...second, url, image, price_min: -3 }] },
      { market: 'alibaba' }).lookup();
    assert.equal(items[0].url, null);
    assert.equal(items[0].image, null);
    assert.equal(items[0].indicativeFrom, null);
  }
});

test('usage anomalies block results, schema failures stay distinct from valid empty responses', async () => {
  for (const credits_used of [true, '1', 0, 2, undefined]) {
    await assert.rejects(fixture({ credits_used, items: [first] }).lookup(), { code: 'UNEXPECTED_CREDITS' });
  }
  for (const payload of [{}, { items: {} }, { items: [null] }, { items: [{ ...first, offer_id: 1e20 }] },
    { items: [{ ...first, currency: 'USD' }] }, { items: [], fetched_at: 'bad stamp' }, { items: [], cached: 'no' }]) {
    await assert.rejects(fixture(payload).lookup(), /Unexpected marketplace/);
  }
  assert.deepEqual(await fixture({ items: [], cached: true }).lookup(),
    { items: [], creditsUsed: 1, cached: true, fetchedAt: null });
});

test('invalid requests never leave the server and HTTP errors do not expose upstream details', async () => {
  for (const options of [{ market: 'other' }, { kind: 'photo', needle }, { kind: 'link', needle: 'a123' },
    { kind: 'photo', market: 'alibaba', needle: 'http://images.invalid/p.jpg' },
    { kind: 'all' }, { secret: '' }, { limit: 21 }, { needle: '' }]) {
    const { lookup, calls } = fixture({}, options);
    await assert.rejects(lookup(), /Invalid marketplace/);
    assert.equal(calls.length, 0);
  }
  for (const fetcher of [async () => new Response('secret', { status: 404 }), async () => { throw Error('secret'); }]) {
    await assert.rejects(fixture({}, { fetcher }).lookup(), { message: 'Provider response unavailable' });
  }
});
