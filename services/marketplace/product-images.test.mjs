import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { lookupApish } from './apish.mjs';
import { lookupApify } from './apify.mjs';
import { lookupDataGuru } from './dataguru.mjs';
import { listingImages } from './listing-fields.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { grantFreeAllowance, openLedger, usage } from './storage.mjs';

const product = 'https://www.alibaba.com/product-detail/children-clothing_123456789.html';
const cover = 'https://s.alicdn.com/@sc04/front.jpg';
const back = 'https://s.alicdn.com/@sc04/back.jpg';
const zoom = 'https://s.alicdn.com/@sc04/fabric.jpg';
const expected = [cover, back, zoom];

test('the standalone gateway and hosted worker apply the same product image rules', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.equal(read('./product-images.mjs'),
    read('../../apps/web/supabase/functions/marketplace-search/product-images.mjs'));
  assert.equal(read('./product-images.mjs'), read('../../apps/mobile/src/lib/product-images.mjs'));
});

test('legacy cards get one safe cover and only distinct supplier photos become a gallery', () => {
  assert.deepEqual(listingImages('alibaba', { image: cover, images: [cover, cover] }), { image: cover });
  assert.deepEqual(listingImages('alibaba', {
    image: 'https://bad.invalid/sale.jpg', sellerImage: cover, queryImage: back, images: [null, false, {}],
  }), { image: null });
  const row = {
    image: cover + '?tracker=private',
    images: [cover, back, back + '?tracking=private', 'https://s.alicdn.com.invalid/c.jpg',
      'https://s.alicdn.com:777/f.jpg', 'https://user@s.alicdn.com/g.jpg',
      'https://cdnimg.chinagoods.com/wrong.jpg', 'data:image/jpeg;base64,test', zoom],
    supplier: { logo: 'https://s.alicdn.com/avatar.jpg' },
  };
  assert.deepEqual(listingImages('alibaba', row), { image: cover, images: expected });
  const gallery = Array.from({ length: 80 }, (_, i) => 'https://cbu01.alicdn.com/' + i + '.jpg');
  assert.deepEqual(listingImages('1688', { images: gallery }), {
    image: gallery[0], images: gallery.slice(0, 12),
  });
});

test('API.SH detail and DataGuru keywords preserve photos from a single response per listing', async () => {
  const base = { market: 'alibaba', secret: 'fixture', limit: 1 };
  const row = { url: product, title: 'Clothing', images: expected, supplier: { country: 'CN' },
    details: { product_id: '999999999', images: ['https://s.alicdn.com/another-product.jpg'] } };
  let calls = 0;
  const detail = await lookupApish({ ...base, kind: 'link', needle: '123456789', detail: true,
    fetcher: async () => {
      calls++;
      return Response.json({ ...row, id: '123456789', credits_used: 1, min_order: '50 units' });
    } });
  const found = await lookupDataGuru({ ...base, kind: 'text', needle: 'clothing',
    fetcher: async () => {
      calls++;
      return Response.json({ query: 'clothing', results: [{
        ...row, product_id: '123456789', price: { min_price: 0.99, currency: 'USD' },
      }] });
    } });
  for (const result of [detail, found]) {
    assert.equal(result.items[0].image, cover);
    assert.deepEqual(result.items[0].images, expected);
  }
  assert.equal(calls, 2);
});

test('filtered photo provider requests product gallery fields and ignores the original input', async () => {
  const photos = ['https://ywgimg.yiwugo.com/front.jpg', 'https://ywgimg.yiwugo.com/side.jpg'];
  const needle = 'https://gateway.invalid/approved/upload?signature=private';
  const result = await lookupApify({ market: 'yiwugo', kind: 'photo', needle, secret: 'fixture', limit: 1,
    fetcher: async url => {
      const fields = new URL(url).searchParams.get('fields').split(',');
      assert.ok(fields.includes('images'));
      assert.ok(!fields.includes('queryImage'));
      return Response.json([{ source: 'yiwugo', title: 'Shirt',
        urlEn: 'https://en.yiwugo.com/product/detail/12345.html', images: photos, queryImage: needle }]);
    } });
  assert.deepEqual(result.items[0].images, photos);
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('market display rights cover all photos before shared caching, with no extra lookup', async t => {
  for (const approved of [true, false]) {
    const db = openLedger();
    t.after(() => db.close());
    grantFreeAllowance(db, { provider: 'apish', units: 1, expiresAt: Date.now() + 3600000, freeOnlyConfirmed: true });
    let calls = 0;
    const service = createMarketplaceSearch(db, {
      approvedMarkets: ['alibaba'], approvedImages: approved ? ['alibaba'] : [],
      keywordProvider: 'apish', apishKey: 'fixture', sharedKeywords: ['shirts'],
      fetcher: async () => {
        calls++;
        return Response.json({ credits_used: 1, products: [{
          id: '123456789', title: 'Shirt', url: product, image: cover, images: expected,
          min_order: '50 units', price_min: 0.99, currency: 'USD',
        }] });
      },
    });
    for (const scope of ['buyer-a', 'buyer-b']) {
      const result = await service.search({ market: 'alibaba', text: 'shirts' }, scope);
      const source = result.sources[0];
      assert.equal(source.cached, scope === 'buyer-b');
      const item = source.items[0];
      assert.equal(item.minimum, '50 units');
      assert.equal(item.indicativeFrom, 0.99);
      if (approved) {
        assert.equal(item.image, cover);
        assert.deepEqual(item.images, expected);
        item.images.length = 0;
      } else {
        assert.equal(item.image, null);
        assert.ok(!('images' in item));
        assert.doesNotMatch(JSON.stringify(result), /alicdn/);
      }
    }
    assert.equal(calls, 1);
    assert.equal(usage(db).budgets[0].reserved, 1);
  }
});
