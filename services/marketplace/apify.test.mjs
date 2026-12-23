import test from 'node:test';
import assert from 'node:assert/strict';
import { planApify, lookupApify } from './apify.mjs';

// Synthetic rows exercise the public actor schemas. No requests leave this process.
const signed = 'https://images.invalid/approved/product-005.jpg?sig=private';
const secret = 'private-test-token';
const longId = '1999999999999999993';
const cgPage = 'https://en.chinagoods.com/product/' + longId;
const ywPage = 'https://en.yiwugo.com/product/detail/12345.html';

async function call(market, kind, needle, rows, limit = 4) {
  let body;
  const { items } = await lookupApify({ market, kind, needle, limit, secret, fetcher: async (raw, init) => {
    const url = new URL(raw);
    const plan = planApify(market, kind, limit);
    assert.equal(url.origin, 'https://api.apify.com');
    assert.equal(url.pathname, '/v2/actors/' + plan.slug + '/run-sync-get-dataset-items');
    assert.ok(!raw.includes('private'));
    assert.equal(init.headers.Authorization, 'Bearer ' + secret);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(url.searchParams.get('maxTotalChargeUsd'), (plan.ceiling / 1e6).toFixed(6));
    assert.equal(url.searchParams.get('forcePermissionLevel'), 'LIMITED_PERMISSIONS');
    assert.equal(url.searchParams.get('restartOnError'), 'false');
    assert.equal(url.searchParams.get('limit'), kind === 'link' ? '1' : String(limit));
    assert.equal(url.searchParams.get('maxItems'), url.searchParams.get('limit'));
    assert.doesNotMatch(url.searchParams.get('fields'), /sourceImage|queryImage|email|mobile|sourceUrl/);
    body = JSON.parse(init.body);
    return Response.json(rows);
  } });
  assert.doesNotMatch(JSON.stringify(items), /private/);
  return { body, items };
}

test('Apify reserves the free-plan ceiling for one bounded search, never for unsupported combinations', () => {
  for (const [market, kind, cost] of [
    ['1688', 'photo', 4000], ['yiwugo', 'photo', 10050], ['chinagoods', 'photo', 20050],
    ['yiwugo', 'text', 16000], ['chinagoods', 'text', 17650],
    ['yiwugo', 'link', 800], ['chinagoods', 'link', 930]
  ]) assert.equal(planApify(market, kind, 20).ceiling, cost);
  assert.equal(planApify('alibaba', 'photo'), null);
  assert.equal(planApify('1688', 'link'), null);
  assert.equal(planApify('yiwugo', 'photo', 21), null);
  assert.equal(planApify('chinagoods', 'text', 0), null);
});

test('1688 image search excludes upsells, ads, duplicate offers and unsafe image hosts', async () => {
  const row = { offerId: '800', titleEn: ' <Canvas> bag ', title: '帆布包', price: 8, priceUsd: 1,
    detailUrl: 'https://detail.1688.com/offer/800.html?tracking=private', queryImage: signed,
    image: 'https://cbu01.alicdn.com/a.jpg', minOrderQuantity: 12, supplier: { companyName: 'Maker' } };
  const { body, items } = await call('1688', 'photo', signed, [
    { ...row, isAd: true }, { ...row, currency: 'EUR' }, { ...row, offerId: '999' }, row, row,
    { ...row, offerId: 801, image: 'https://cbu01.alicdn.com.invalid/a.jpg', detailUrl: null, price: -1 },
    { ...row, offerId: 802, detailUrl: null }
  ], 2);
  assert.deepEqual(body, { imageUrls: [signed], maxResultsPerImage: 2, maxItems: 2, maxImages: 1,
    includeDetails: false, excludeAds: true, onePerSupplier: true });
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { id: '800', title: 'Canvas bag', currency: 'CNY', indicativeFrom: 8,
    url: 'https://detail.1688.com/offer/800.html', image: row.image, minimum: 12, seller: 'Maker' });
  assert.equal(items[1].image, null);
  assert.equal(items[1].indicativeFrom, null);
});

test('Yiwugo image search uses only its chosen source and excludes weak and unrelated rows', async () => {
  const row = { source: 'yiwugo', title: 'Knee pad', priceCNY: 7, moq: 2, sourceImage: signed,
    urlEn: ywPage, shopName: 'Yiwu' };
  const { body, items } = await call('yiwugo', 'photo', signed, [
    { ...row, matchConfidence: 'low' }, { ...row, source: 'alibaba' },
    { ...row, urlEn: 'https://evil.invalid/product/detail/12345.html' }, { status: 'weak_match' }, row
  ]);
  assert.deepEqual(body.sources, ['yiwugo']);
  assert.deepEqual(body.imageUrls, [signed]);
  assert.deepEqual(items, [{ id: '12345', title: 'Knee pad', currency: 'CNY', indicativeFrom: 7,
    minimum: 2, seller: 'Yiwu', image: null, url: ywPage }]);
});

test('Yiwugo keyword and exact product lookups strip contacts and reject a substituted ID', async () => {
  const row = { productId: '12345', productName: 'Glass', productUrl: ywPage,
    priceMin: 1.25, moqText: '6 pieces', shopName: 'Shop', mobile: 'private',
    image: 'https://ywgimg.yiwugo.com/a.jpg' };
  const found = await call('yiwugo', 'text', 'glass', [row]);
  assert.deepEqual(found.body, { searchTerms: ['glass'], maxResultsPerSearch: 4, scrapeDetails: false, skipAds: true });
  assert.deepEqual(found.items, [{ id: '12345', title: 'Glass', currency: 'CNY', indicativeFrom: 1.25,
    image: row.image, minimum: '6 pieces', seller: 'Shop', url: ywPage }]);
  const direct = await call('yiwugo', 'link', '12345', [{ ...row, priceNegotiable: true }]);
  assert.deepEqual(direct.body, { searchTerms: [ywPage], maxResultsPerSearch: 1, scrapeDetails: true, skipAds: true });
  assert.equal(direct.items[0].indicativeFrom, null);
  await assert.rejects(call('yiwugo', 'link', '12346', [row]), /Unexpected marketplace/);
});

test('Chinagoods text and link lookups retain a 19-digit ID and suppress the undocumented price scale', async () => {
  const row = { productId: longId, title: 'Lamp', supplierName: 'Shop', price: 1500,
    imageUrl: 'https://cdnimg.chinagoods.com/a.jpg', minimumOrderQuantity: 1,
    sourceUrl: 'https://en.chinagoods.com/search?keyword=lamp' };
  const found = await call('chinagoods', 'text', 'lamp', [row]);
  assert.deepEqual(found.body, { searchKeywords: ['lamp'], startUrls: [], onlyChanged: false,
    includeProductImages: true, maxItems: 4 });
  assert.deepEqual(found.items, [{ id: longId, title: 'Lamp', currency: 'CNY', indicativeFrom: null,
    image: row.imageUrl, minimum: 1, seller: 'Shop', url: cgPage }]);
  const direct = await call('chinagoods', 'link', longId, [row]);
  assert.deepEqual(direct.body, { searchKeywords: [], startUrls: [{ url: cgPage }],
    onlyChanged: false, includeProductImages: true, maxItems: 1 });
  assert.deepEqual(direct.items, found.items);
  await assert.rejects(call('chinagoods', 'link', '777', [row]), /Unexpected marketplace/);
});

test('Chinagoods photo keeps the documented CNY price and uses the listing image only', async () => {
  const row = { productId: longId, title: 'Lamp', price: 15, searchImage: signed,
    url: 'https://en.chinagoods.com/product/blue-lamp_' + longId, image: 'https://cdnimg.chinagoods.com/lamp.jpg' };
  const { body, items } = await call('chinagoods', 'photo', signed, [
    { ...row, productId: Number(longId) }, { ...row, url: 'javascript:invalid' }, row
  ]);
  assert.deepEqual(body, { imageUrls: [signed], maxResultsPerImage: 4, sort: 'best_match' });
  assert.deepEqual(items, [{ id: longId, title: 'Lamp', currency: 'CNY', indicativeFrom: 15,
    image: row.image, minimum: null, seller: null, url: row.url }]);
});

test('invalid inputs never reach a provider, transport and schema failures stay distinct from empty results', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error('private'); };
  for (const [kind, needle] of [['photo', 'http://images.invalid/x'], ['link', '111?foo=bad'],
    ['text', 'https://other.invalid/'], ['text', ''], ['text', 'a\nb']]) {
    await assert.rejects(lookupApify({ market: 'yiwugo', kind, needle, fetcher, secret }), /Invalid marketplace/);
  }
  assert.equal(calls, 0);
  await assert.rejects(lookupApify({ market: 'yiwugo', kind: 'text', needle: 'shoes', fetcher, secret }),
    { message: 'Provider response unavailable' });
  assert.equal(calls, 1);
  await assert.rejects(call('yiwugo', 'text', 'shoes', { error: 'private' }), /Unexpected marketplace/);
  await assert.rejects(call('yiwugo', 'photo', signed, [{ status: 'image_error' }]), /Unexpected marketplace/);
  await assert.rejects(call('chinagoods', 'text', 'lamp', [{}]), /Unexpected marketplace/);
  assert.deepEqual((await call('yiwugo', 'photo', signed, [{ status: 'no_match' }])).items, []);
});
