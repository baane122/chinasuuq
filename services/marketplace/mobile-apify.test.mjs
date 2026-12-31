import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { openLedger, grantFreeAllowance, stopProvider, usage } from './storage.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { photoVault } from './photo-vault.mjs';
import { startMarketplaceServer } from './marketplace-server.mjs';
import { createMarketClient } from '../../apps/mobile/src/lib/marketApi.ts';
import { markets } from './marketplace-input.mjs';
const ids = ['973748479679', '1601669822669', '985744440', '2049020114919456770'];
const galleries = ['s.alicdn.com', 's.alicdn.com', 'ywgimg.yiwugo.com', 'cdnimg.chinagoods.com']
  .map((host, i) => ['front', 'back', 'detail'].map(angle => 'https://' + host + '/' + ids[i] + '/' + angle + '.jpg'));
const links = [
  'https://detail.1688.com/offer/973748479679.html',
  'https://www.alibaba.com/product-detail/p_1601669822669.html',
  'https://en.yiwugo.com/product/detail/985744440.html',
  'https://en.chinagoods.com/product/2049020114919456770',
];
function fixtures(t, opts = {}) {
  const db = openLedger();
  t.after(() => db.close());
  grantFreeAllowance(db, {
    provider: 'apify',
    units: 500000,
    expiresAt: Date.now() + 3600000,
    freeOnlyConfirmed: true,
  });
  const photos = photoVault('https://gateway.invalid');
  const calls = [],
    paths = [];
  const settings = {
    apifyOnly: true,
    approvedMarkets: markets,
    photoMarkets: markets,
    approvedImages: markets,
    photos,
    apifyToken: 'fixture',
    ...opts,
    fetcher: async (href, init) => {
      const u = new URL(href);
      assert.equal(u.origin, 'https://api.apify.com');
      assert.equal(init.redirect, 'error');
      if (u.pathname.endsWith('/me'))
        return Response.json({ data: { plan: { id: opts.paid ? 'PAID' : 'FREE' } } });
      if (u.pathname.endsWith('/limits'))
        return Response.json({
          data: {
            limits: { maxMonthlyUsageUsd: 5 },
            current: { monthlyUsageUsd: opts.used ?? 0 },
            monthlyUsageCycle: { endAt: new Date(Date.now() + 600000) },
          },
        });
      const body = JSON.parse(init.body);
      calls.push({ u, body });
      assert.equal(u.searchParams.get('forcePermissionLevel'), 'LIMITED_PERMISSIONS');
      assert.ok(u.searchParams.get('build'));
      const cap = Number(u.searchParams.get('maxTotalChargeUsd'));
      assert.ok(cap > 0 && cap <= 0.022);
      if (body.imageUrls) {
        const path = new URL(body.imageUrls[0]).pathname;
        paths.push(path);
        assert.ok(photos.get(path));
        assert.equal((await sharp(photos.get(path)).metadata()).exif, undefined);
      }
      if (u.pathname.includes('scrapewise') && opts.issue)
        return opts.issue === 429
          ? Response.json({}, { status: 429 })
          : Response.json([{ type: 'error', errorCode: 'NO_DATA' }]);
      const i = u.pathname.includes('1688')
        ? 0
        : u.pathname.includes('chinagoods')
          ? 3
          : u.pathname.includes('yiwugo') || body.sources?.[0] === 'yiwugo'
            ? 2
            : 1;
      const id = ids[i],
        url = links[i],
        title = 'Bag';
      const row =
        i === 0
          ? { offerId: id, url, title }
          : body.sources
            ? { url, title, source: body.sources[0] }
            : i === 2
              ? { productId: id, productName: title, urlEn: url }
              : { productId: id, url, title };
      return Response.json([
        { ...row, supplierPhone: 'never-share', imageUrl: 'https://unapproved.invalid/photo.jpg',
          images: [...galleries[i], galleries[i][0] + '?tracking=private', ...(body.imageUrls ?? [])] },
      ]);
    },
  };
  const service = createMarketplaceSearch(db, settings);
  return { db, settings, calls, paths, photos, service };
}
test('Mobile gateway does not use API.SH or run YiwuGo without its rights gate', async (t) => {
  const { service, calls } = fixtures(t);
  const r = await service.search({ market: 'auto', text: 'school bag' }, 'g');
  assert.deepEqual(
    r.sources.map((x) => x.state),
    ['results', 'results', 'source-off', 'results'],
  );
  assert.equal(calls.length, 3);
  assert.equal(JSON.stringify(r).includes('never-share'), false);
  assert.deepEqual(await service.photoMarketsReady(), ['1688', 'alibaba', 'chinagoods']);
});
test('No actors on paid plans, low balances or emergency stop', async (t) => {
  for (const option of [{ paid: true }, { used: 4.9 }, {}]) {
    const { service, db, calls } = fixtures(t, option);
    if (!Object.keys(option).length) stopProvider(db, 'apify');
    assert.deepEqual(await service.photoMarketsReady(), []);
    assert.equal(
      (await service.search({ market: '1688', text: 'bag' }, 's')).sources[0].state,
      'allowance-stop',
    );
    assert.equal(calls.length, 0);
  }
});
test('1688 error-only rows recover once within one reservation. A provider limit stops immediately', async (t) => {
  for (const issue of ['no-data', 429]) {
    const { service, calls, db } = fixtures(t, { issue });
    const r = await service.search({ market: '1688', text: 'wheel loader' }, 'g');
    assert.equal(calls.length, issue === 429 ? 1 : 2);
    assert.equal(usage(db).budgets[0].reserved, 4000);
    assert.equal(r.sources[0].state, issue === 429 ? 'unavailable' : 'results');
  }
});
test('Native session, photo checks, consent, deleted URLs, permissioned routes and exact ID cache', async (t) => {
  const { db, settings, calls, photos, paths } = fixtures(t, { yiwugoApproved: true });
  const app = await startMarketplaceServer({ db, settings });
  t.after(() => app.close());
  const client = () =>
    createMarketClient('https://gateway.invalid', (url, init) =>
      fetch(app.local + new URL(url).pathname, init),
    );
  const mobile = client();
  const jpeg = await sharp({ create: { width: 24, height: 24, channels: 3, background: 'white' } })
    .withMetadata()
    .jpeg()
    .toBuffer();
  const photo = 'data:image/jpeg;base64,' + jpeg.toString('base64');
  await assert.rejects(mobile.search({ photo, market: 'auto' }), /invalid_photo/);
  await assert.rejects(mobile.search({ photo, market: 'auto', consent: true }), /expired/);
  assert.deepEqual(await mobile.photoMarkets(), markets);
  assert.equal(calls.length, 0);
  for (const query of [
    { text: 'bag', market: 'auto' },
    { market: 'auto', photo, consent: true },
  ]) {
    const result = await mobile.search(query);
    assert.deepEqual(
      result.sources.map((s) => s.items[0]?.id),
      ids,
    );
    for (const [index, source] of result.sources.entries()) {
      assert.equal(source.items[0].image, galleries[index][0]);
      assert.deepEqual(source.items[0].images, galleries[index]);
    }
    assert.doesNotMatch(JSON.stringify(result), /gateway.invalid|unapproved.invalid|tracking=private/);
  }
  assert.equal(paths.length, 4);
  assert.equal(new Set(paths).size, 1);
  assert.equal(photos.get(paths[0]), null);
  for (const [i, text] of links.entries()) {
    const res = await mobile.search({ market: 'auto', text });
    assert.equal(res.sources[0].items[0]?.id, ids[i]);
    assert.deepEqual(res.sources[0].items[0].images, galleries[i]);
    assert.equal(res.sources[0].cached, i === 3);
  }
  const other = await client().search({ market: 'auto', text: links[3] });
  assert.equal(other.sources[0].state, 'manual-review');
  assert.equal(calls.length, 11);
});
test('Production config defaults to Apify and excludes unapproved YiwuGo', async () => {
  const { config } = await import('./marketplace-config.mjs');
  const env = { CS_PUBLIC_ORIGIN: 'https://search.invalid', CS_MARKETS: '1688,yiwugo' };
  assert.deepEqual(config(env).approvedMarkets, ['1688']);
  assert.equal(config(env).apifyOnly, true);
  assert.deepEqual(config({ ...env, CS_YIWUGO_WRITTEN_PERMISSION: 'confirmed' }).approvedMarkets, [
    '1688',
    'yiwugo',
  ]);
});
