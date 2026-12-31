// Run offline with node --test apps/web/supabase/tests/customer-marketplace-search.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// Run the actual Edge Function and its local modules. Only inject the Deno
// entry point, Supabase and fetch so no account, customer or network is used.
const entry = new URL("../functions/marketplace-search/index.ts", import.meta.url);
const local = createRequire(entry);
const source = ts.transpileModule(readFileSync(entry, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const boot = compileFunction(source, ["exports", "require", "Deno", "fetch", "Date", "globalThis"], { filename: entry.pathname });
const origin = "https://example.supabase.co";
const headers = {
  "content-type": "application/json", apikey: "public", authorization: "Bearer public",
  "cf-connecting-ip": "192.0.2.50", "x-forwarded-for": "192.0.2.50",
};
const preflight = { action: "photo-markets" };
const keyword = { action: "search", kind: "text", market: "1688", query: "bags" };
const link = { ...keyword, kind: "link", query: "https://detail.1688.com/offer/123456789.html?tracking=private-tag" };
// A solid 8x8 JPEG with a synthetic APP1 payload to check metadata stripping.
const jpeg = Buffer.from("/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKjAB//Z", "base64");
const pixels = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([255, 225, 0, 5]), Buffer.from("GPS"), jpeg.subarray(2)]);
const image = { action: "search-photo", market: "1688", consent: true, photo: "data:image/jpeg;base64," + pixels.toString("base64") };
const listing = {
  title: "Canvas <b>bag</b>", offerId: "123456789", url: link.query, minOrderQuantity: 12,
  currency: "CNY", price: 3, imageUrl: "https://images.alicdn.com/bag.jpg?tracking=private-tag",
};

function fixture(options = {}) {
  const rpc = [], runs = [], uploads = [], signatures = [], removed = [], calls = [];
  const env = { SUPABASE_URL: origin, SUPABASE_ANON_KEY: "public", SUPABASE_SERVICE_ROLE_KEY: "server-only" };
  const db = {
    async rpc(name, args) {
      rpc.push({ name, ...args });
      if (name === options.fail) return { error: new Error("offline") };
      if (name === "marketplace_customer_admit") {
        const budget = options.legacy ? {} : {
          decision: options.admission ?? "read", remaining: options.remaining ?? 100000,
        };
        options.onAdmit?.();
        return { data: { allowed: !options.denied, hit: options.hit ?? null, ...budget } };
      }
      if (name === "marketplace_customer_store") {
        await options.onStore?.();
        return { data: true };
      }
      if (name === "marketplace_worker_credential" && args.p_provider === "apify") return { data: "provider-only" };
      if (name === "marketplace_pilot_meter" && ["read", "reserve"].includes(args.p_action)) {
        const decision = args.p_action === "read"
          ? (options.read ?? options.decision ?? "read") : (options.decision ?? "reserved");
        return { data: { decision, remaining: options.remaining ?? 100000 } };
      }
      throw Error("Unexpected RPC " + name);
    },
    storage: {
      async getBucket(id) {
        return { data: { id, public: !!options.publicBucket, allowed_mime_types: ["image/jpeg"], file_size_limit: 1048576 } };
      },
      from(bucket) {
        return {
          list: async () => ({ data: [] }),
          upload: async (path, bytes) => {
            uploads.push({ bucket, path, bytes });
            return { data: { path } };
          },
          createSignedUrl: async (path, ttl) => {
            signatures.push({ path, ttl });
            if (options.noSignature) return { error: Error("offline") };
            return { data: { signedUrl: origin + "/storage/v1/object/sign/" + bucket + "/" + path + "?token=fixture-token" } };
          },
          remove: async paths => { removed.push(...paths); return {}; },
        };
      },
    },
  };
  async function fetch(url, init) {
    const u = new URL(url);
    calls.push(u.pathname);
    if (u.origin !== "https://api.apify.com") throw Error("Unknown origin");
    if (u.pathname.endsWith("/me")) return Response.json({ data: { plan: { id: options.plan ?? "FREE", name: "Free" } } });
    if (u.pathname.endsWith("/limits")) return Response.json({ data: {
      limits: { maxMonthlyUsageUsd: options.max ?? 5 }, current: { monthlyUsageUsd: options.used ?? 0 },
      monthlyUsageCycle: { endAt: new Date(Date.now() + (options.expired ? -1 : 3600000)) },
    } });
    runs.push({ u, input: JSON.parse(init.body), redirect: init.redirect });
    await options.onActor?.(init.signal);
    return Response.json(options.rows ?? [listing], { status: options.status ?? 201 });
  }
  let handle;
  boot({}, id => id === "jsr:@supabase/supabase-js@2" ? { createClient: () => db } : local(id), {
    env: { get: name => env[name] }, serve: callback => { handle = callback; },
  }, fetch, class extends Date { static now() { return options.now?.() ?? Date.now(); } },
  { EdgeRuntime: options.runtime });
  async function post(body, override = {}, signal) {
    const req = new Request(origin + "/functions/v1/marketplace-search", {
      method: "POST", headers: { ...headers, ...override }, body: JSON.stringify(body), signal,
    });
    const response = await handle(req, { remoteAddr: { hostname: "192.0.2.50" } });
    const raw = await response.text();
    assert.doesNotMatch(raw, /provider-only|server-only|fixture-token|private-tag|192\.0\.2\.50|"(remaining|reserved|granted|expiresAt|apify|apish)"/);
    return { status: response.status, data: JSON.parse(raw) };
  }
  return { post, rpc, runs, uploads, signatures, removed, calls };
}

test("guests get only available photo markets, with no upload or charge", async () => {
  const f = fixture();
  const { data } = await f.post(preflight);
  assert.deepEqual(data, { ok: true, markets: ["1688", "alibaba", "chinagoods"] });
  assert.deepEqual(f.runs, []);
  assert.deepEqual(f.uploads, []);
  assert.ok(!f.rpc.some(r => r.p_action === "reserve"));
  assert.match(f.rpc.find(r => r.name === "marketplace_customer_admit").p_client, /^[0-9a-f]{64}$/);
  const low = await fixture({ remaining: 2000 }).post(preflight);
  assert.deepEqual(low.data.markets, ["1688"]);
});

test("public requests cannot manage the pilot or select a demo, multiple sources, or custom provider input", async () => {
  const f = fixture();
  for (const body of [
    { action: "read" }, { action: "stop", provider: "apify" }, { action: "accounts" },
    { ...keyword, kind: "photo", query: "" }, { ...keyword, market: "auto" },
    { ...keyword, market: "yiwugo" }, { ...keyword, maxItems: 40 }, { ...preflight, photo: image.photo },
    { ...link, query: "https://example.invalid/offer/123456789.html" }, { ...link, market: "alibaba" },
    { ...image, consent: false }, { ...image, consent: undefined }, { ...image, consent: "yes" },
    { ...image, imageUrls: [link.query] }, { ...image, photo: "data:image/jpeg;base64,/9j/AAAA" },
    { ...image, market: "auto" }, { ...image, market: "yiwugo" },
    { ...image, photo: "x".repeat(1400001) },
  ]) {
    const { data } = await f.post(body);
    assert.ok(data.error && !data.ok, JSON.stringify(Object.keys(body)));
  }
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.uploads, []);
  assert.ok(!f.rpc.some(r => r.name === "marketplace_pilot_meter" && r.p_action !== "read"));
});

test("wrong public credentials and untrusted browser origins fail before any provider or database call", async () => {
  const f = fixture();
  for (const override of [{ apikey: "" }, { authorization: "" }, { origin: "https://another.invalid" }]) {
    const { status } = await f.post(keyword, override);
    assert.ok([401, 403].includes(status));
  }
  assert.deepEqual(f.rpc, []);
  assert.deepEqual(f.calls, []);
});

test("admission, ledger, free balance and private storage failures never launch a photo search", async () => {
  for (const options of [
    { denied: true }, { fail: "marketplace_customer_admit" }, { fail: "marketplace_pilot_meter" },
    { decision: "stopped", remaining: 0 }, { decision: "allowance-stop" }, { decision: "busy" },
    { used: 4.9 }, { plan: "PAID" }, { publicBucket: true }, { expired: true }, { max: 50 },
    { fail: "marketplace_worker_credential" },
  ]) {
    const f = fixture(options);
    const { status, data } = await f.post(image);
    if (options.denied) assert.equal(status, 429);
    assert.ok(data.error && !data.ok, JSON.stringify(options));
    assert.deepEqual(f.runs, []);
    assert.deepEqual(f.uploads, []);
  }
});

test("one named source receives one short-lived link to a cleaned JPEG, always deleted", async () => {
  for (const opts of [{}, { status: 500 }, { noSignature: true }]) {
    const f = fixture(opts);
    const { data } = await f.post(image);
    assert.equal(f.uploads.length, 1);
    const [{ bucket, path, bytes }] = f.uploads;
    assert.equal(bucket, "marketplace-search-photos");
    assert.deepEqual(Buffer.from(bytes), jpeg);
    assert.equal(f.signatures[0].path, path);
    assert.ok(f.signatures[0].ttl > 0 && f.signatures[0].ttl <= 120);
    assert.deepEqual(f.removed, [path]);
    assert.equal(f.runs.length, opts.noSignature ? 0 : 1);
    if (!opts.noSignature) {
      const [{ u, input }] = f.runs;
      assert.match(u.pathname, /1688-image-search/);
      assert.equal(input.sortBy, "relevance");
      assert.equal(input.minSimilarity, 0.2);
      assert.deepEqual(input.imageUrls, [origin + "/storage/v1/object/sign/" + bucket + "/" + path + "?token=fixture-token"]);
      assert.equal(Number(u.searchParams.get("maxTotalChargeUsd")), 0.002);
    }
    if (!opts.status && !opts.noSignature) {
      assert.equal(data.ok, true);
      assert.equal(data.items[0].minimum, 12);
      assert.equal(data.items[0].market, "1688");
    } else assert.ok(data.error);
    assert.ok(!f.rpc.some(r => r.name === "marketplace_customer_store" || r.p_cache_key));
    assert.doesNotMatch(JSON.stringify(f.rpc), /GPS|data:image|fixture-token|192\.0\.2\.50/);
  }
});

test("generic searches share verified listings while user-supplied links and specific queries are uncached", async () => {
  const f = fixture();
  const { data } = await f.post(keyword);
  assert.equal(data.ok, true);
  assert.equal(data.cached, false);
  assert.equal(data.items[0].title, "Canvas bag");
  assert.ok(f.rpc.some(r => r.name === "marketplace_customer_store"));
  const cached = fixture({ hit: { items: data.items, fetchedAt: data.fetchedAt } });
  const hit = await cached.post({ ...keyword, query: "Boorsooyin" });
  assert.equal(cached.rpc[0].p_cache_key, f.rpc[0].p_cache_key);
  assert.equal(hit.data.cached, true);
  assert.deepEqual(hit.data.items, data.items);
  assert.deepEqual(cached.runs, []);
  assert.ok(!cached.rpc.some(r => r.p_action === "reserve"));
  const stopped = fixture({ admission: "stopped", hit: { items: data.items, fetchedAt: data.fetchedAt } });
  assert.equal((await stopped.post(keyword)).data.error, "stopped");
  for (const request of [link, { ...keyword, query: "My custom bags 6578" }]) {
    const fresh = fixture();
    const result = await fresh.post(request);
    assert.equal(result.data.ok, true);
    assert.equal(fresh.runs.length, 1);
    assert.doesNotMatch(JSON.stringify(fresh.runs[0].input), /private-tag/);
    assert.ok(!fresh.rpc.some(r => r.name === "marketplace_customer_store" || r.p_cache_key));
    assert.doesNotMatch(JSON.stringify(fresh.rpc), /private-tag|custom bags|192\.0\.2\.50/);
  }
});

test("cached shoes need just one admission RPC, with English titles and the original timestamp", async () => {
  const hit = {
    items: [{ market: "1688", id: "123456789", title: "女鞋厚底透气运动鞋", minimum: 1 }],
    fetchedAt: new Date(Date.now() - 3600_000).toISOString(),
  };
  const f = fixture({ hit, remaining: 0 });
  const { data } = await f.post({ ...keyword, query: " Kabo " });
  assert.equal(data.cached, true);
  assert.equal(data.fetchedAt, hit.fetchedAt);
  assert.equal(data.items[0].title, "Women’s platform sneakers · Breathable");
  assert.equal(data.items[0].minimum, 1);
  assert.equal(f.rpc.length, 1);
  assert.equal(f.rpc[0].p_cache_key, "1688:shoes");
  assert.deepEqual(f.calls, []);
  for (const opts of [{ admission: "stopped" }, { legacy: true, decision: "stopped" }]) {
    const stopped = fixture({ ...opts, hit });
    assert.deepEqual((await stopped.post(keyword)).data, { error: "stopped" });
    assert.deepEqual(stopped.calls, []);
  }
});

test("only exact public terms are shared, with one key per market", async () => {
  for (const [query, expected] of [
    ["  Wireless    Earbuds  ", "wireless earbuds"], ["shoe", "shoes"], ["BACKPACKS", "backpacks"],
    ["my shoes", null], ["bags2", null], ["private handbags", null], ["toString", null],
  ]) {
    const f = fixture({ admission: "busy" });
    const { data } = await f.post({ ...keyword, query, market: "alibaba" });
    assert.equal(f.rpc[0].p_cache_key, expected ? "alibaba:" + expected : null);
    assert.equal(data.error, "busy");
    assert.deepEqual(f.calls, []);
  }
});

test("paused, exhausted or too-frequent searches stop before the vault and provider checks", async () => {
  for (const opts of [{ admission: "stopped" }, { admission: "busy" }, { remaining: 3999 }, { denied: true }]) {
    const f = fixture(opts);
    assert.ok((await f.post(keyword)).data.error);
    assert.equal(f.rpc.length, 1);
    assert.deepEqual(f.calls, []);
  }
  const race = fixture({ decision: "stopped" });
  assert.equal((await race.post(keyword)).data.error, "stopped");
  assert.equal(race.runs.length, 0);
});

test("concurrent shoppers on one worker share a public lookup, with independent admission", async () => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers(), admitted = Promise.withResolvers();
  let count = 0;
  const f = fixture({
    onActor() { entered.resolve(); return release.promise; },
    onAdmit() { if (++count === 2) admitted.resolve(); },
  });
  const first = f.post(keyword);
  await entered.promise;
  const second = f.post({ ...keyword, query: "Boorsooyin" }, { "cf-connecting-ip": "192.0.2.51" });
  await admitted.promise;
  await new Promise(resolve => setImmediate(resolve));
  release.resolve();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.data.ok, true);
  assert.deepEqual(a.data, b.data);
  assert.equal(f.rpc.filter(r => r.p_action === "reserve").length, 1);
  assert.equal(f.runs.length, 1);
  const clients = f.rpc.filter(r => r.name === "marketplace_customer_admit");
  assert.notEqual(clients[0].p_client, clients[1].p_client);
  assert.ok((await f.post(keyword)).data.ok);
  assert.equal(f.runs.length, 2, "worker must release completed lookups");
});

test("the cache write runs outside the shopper response and never retries a provider", async () => {
  const completion = Promise.withResolvers();
  let background;
  const f = fixture({
    runtime: { waitUntil(promise) { background = promise; } },
    onStore: () => completion.promise,
  });
  const { data } = await f.post(keyword);
  assert.ok(data.ok && background);
  completion.reject(Error("storage unavailable"));
  await background;
  assert.equal(f.runs.length, 1);
});

test("Alibaba.com and ChinaGoods each send the photo only to the selected market and reserve its exact cap", async () => {
  for (const [market, cap, url] of [
    ["alibaba", 12000, "https://www.alibaba.com/product-detail/p_123456789.html"],
    ["chinagoods", 22000, "https://en.chinagoods.com/product/123456789"],
  ]) {
    const f = fixture({ rows: [{ ...listing, url }, listing] });
    const { data } = await f.post({ ...image, market });
    assert.deepEqual(data.items.map(item => item.market), [market]);
    assert.equal(f.runs.length, 1);
    const [{ input, u, redirect }] = f.runs;
    if (market === "alibaba") assert.deepEqual(input.sources, ["alibaba"]);
    else assert.match(u.pathname, /chinagoods/);
    assert.equal(redirect, "error");
    assert.equal(u.searchParams.get("forcePermissionLevel"), "LIMITED_PERMISSIONS");
    assert.equal(Number(u.searchParams.get("maxTotalChargeUsd")), cap / 1e6);
    assert.deepEqual(f.rpc.filter(r => r.p_action === "reserve").map(r => r.p_units), [cap]);
    assert.deepEqual(f.removed, [f.uploads[0].path]);
  }
});

test("1688 fallback respects provider limits and is covered by one reservation", async () => {
  for (const status of [402, 408, 429, 500, 504]) {
    const f = fixture({ status });
    const { data } = await f.post(keyword);
    assert.equal(data.error, [402, 429].includes(status) ? "provider_limit" : "provider_unavailable");
    assert.equal(f.runs.length, status === 500 ? 2 : 1);
    assert.deepEqual(f.rpc.filter(r => r.p_action === "reserve").map(r => r.p_units), [4000]);
    assert.ok(f.runs.every(({ u }) => u.pathname.includes("1688")));
  }
});

test("bounded actor requests use a single deadline including retries and free checks", async () => {
  for (const [body, cap] of [[keyword, 16], [link, 19], [image, 31]]) {
    const f = fixture();
    assert.equal((await f.post(body)).data.ok, true);
    const seconds = Number(f.runs[0].u.searchParams.get("timeout"));
    assert.ok(seconds > 0 && seconds <= cap);
  }
  for (const elapsed of [5000, 12000]) {
    let clock = Date.now();
    const f = fixture({ now: () => clock, status: 500, onActor: () => { clock += elapsed; } });
    assert.ok((await f.post(keyword)).data.error);
    assert.deepEqual(f.runs.map(r => +r.u.searchParams.get("timeout")), elapsed === 5000 ? [16, 11] : [16]);
  }
  const stopped = fixture({ status: 500, read: "stopped" });
  assert.equal((await stopped.post(keyword)).data.error, "stopped");
  assert.equal(stopped.runs.length, 1);
});

test("cancellation does not dispatch a backup, and a temporary photo is still removed", async () => {
  for (const request of [keyword, image]) {
    const controller = new AbortController();
    const f = fixture({ onActor(signal) { controller.abort(); signal.throwIfAborted(); } });
    const { data } = await f.post(request, {}, controller.signal);
    assert.equal(data.error, "provider_unavailable");
    assert.equal(f.runs.length, 1);
    assert.equal(f.removed.length, request === image ? 1 : 0);
  }
});

test("mobile photo, keyword and product-link flows round-trip through the guest handler with no login", async () => {
  const { availableCustomerPhotoMarkets, searchCustomerPhoto, searchCustomerMarket } =
    await import("../../../mobile/src/lib/marketApi.ts");
  const endpoint = { url: "https://athkmrvsaijwgsyvwrbp.supabase.co", anonKey: headers.apikey };
  const f = fixture();
  const transport = async (url, options) => {
    assert.equal(url, endpoint.url + "/functions/v1/marketplace-search");
    assert.equal(options.credentials, "omit");
    const sent = Object.fromEntries(new Headers(options.headers));
    assert.equal(sent.authorization, headers.authorization);
    assert.equal(sent.apikey, headers.apikey);
    const { status, data } = await f.post(JSON.parse(options.body), sent);
    return Response.json(data, { status });
  };
  assert.ok((await availableCustomerPhotoMarkets(endpoint, undefined, transport)).includes("1688"));
  assert.equal(f.runs.length, 0);
  const results = [
    await searchCustomerPhoto(image, endpoint, undefined, transport),
    await searchCustomerMarket({ kind: "text", text: "bags", market: "1688" }, endpoint, undefined, transport),
    await searchCustomerMarket({ kind: "link", text: link.query, market: "auto" }, endpoint, undefined, transport),
  ];
  assert.deepEqual(results.map(r => r.kind), ["photo", "text", "link"]);
  for (const { sources } of results) {
    assert.equal(sources.length, 1);
    assert.equal(sources[0].state, "results");
    assert.equal(sources[0].items[0].minimum, 12);
    assert.equal(sources[0].items[0].id, listing.offerId);
  }
  assert.equal(f.runs.length, 3);
});

test("Alibaba keyword, link and photo listings keep the same gallery without additional provider calls", async () => {
  const query = "https://www.alibaba.com/product-detail/Kids-clothing_1600123456789.html";
  const cover = "https://sc04.alicdn.com/kf/outfit.jpg";
  const back = "https://s.alicdn.com/@sc04/kf/back.png";
  const size = "https://sc04.alicdn.com/kf/size.jpg";
  const row = {
    title: "Kids clothes", url: query, productId: "1600123456789",
    currency: "USD", priceMin: 0.99, minOrderQuantity: 50,
    imageUrl: "https://s.alicdn.com/@sc04/kf/outfit.jpg_300x300.jpg?tracking=private-tag",
    images: [cover, back + "?tracking=private-tag", { url: size + "#private-tag" }, cover],
    supplier: { images: ["https://sc04.alicdn.com/kf/private-tag.jpg"] },
    thumbnail: "https://sc04.alicdn.com/kf/cover-small.jpg",
  };
  for (const body of [keyword, { ...link, query }, image]) {
    const f = fixture({ rows: [row] });
    const { data } = await f.post({ ...body, market: "alibaba" });
    assert.equal(data.ok, true);
    assert.equal(data.items[0].image, cover);
    assert.deepEqual(data.items[0].images, [cover, back, size]);
    assert.equal(data.items[0].indicativeFrom, 0.99);
    assert.equal(data.items[0].minimum, 50);
    assert.equal(data.items[0].currency, "USD");
    assert.equal(f.runs.length, 1);
    assert.equal(f.rpc.filter(r => r.p_action === "reserve").length, 1);
    if (body.kind !== undefined) assert.equal(f.runs[0].input.includeDetails, body.kind === "link");
    const stored = f.rpc.find(r => r.name === "marketplace_customer_store");
    if (body.kind === "text") {
      assert.deepEqual(stored.p_items[0].images, [cover, back, size]);
      const cached = fixture({ hit: { items: stored.p_items, fetchedAt: data.fetchedAt } });
      const response = await cached.post({ ...body, market: "alibaba" });
      assert.deepEqual(response.data.items, data.items);
      assert.deepEqual(cached.calls, []);
    } else assert.equal(stored, undefined);
  }
});

test("1688 product details and ChinaGoods search read their own photo arrays only", async () => {
  const first = "https://images.alicdn.com/bag.jpg";
  const other = "https://cbu01.alicdn.com/img/ibank/other.jpg";
  const extra = "https://cbu01.alicdn.com/img/ibank/extra.png";
  const f = fixture({ rows: [{
    ...listing, mainImages: [other + "_100x100.jpg", other + "_640x640.jpg"],
    details: { offerId: listing.offerId, imageList: [{ originalUrl: other, url: "https://images.alicdn.com/private-tag.jpg" }, { imageUrl: extra }] },
    productInfo: { offerId: "987654321", images: ["https://cbu01.alicdn.com/private-tag.jpg"] },
  }] });
  const { data } = await f.post(link);
  assert.deepEqual(data.items[0].images, [first, other, extra]);
  assert.equal(f.runs.length, 1);
  assert.equal(f.runs[0].input.mode, "details");

  const cgPhotos = ["https://cdnimg.chinagoods.com/set.jpg", "https://img.chinagoods.com/set2.webp"];
  const cg = fixture({ rows: [{
    ...listing, url: "https://en.chinagoods.com/product/123456789",
    productImages: [{ src: "//cdnimg.chinagoods.com/set.jpg" }, { url: cgPhotos[1] }],
    gallery: [first, "https://cdnimg.chinagoods.com.invalid/forged.jpg"],
  }] });
  const cgResult = await cg.post({ ...keyword, market: "chinagoods" });
  assert.deepEqual(cgResult.data.items[0].images, cgPhotos);
  assert.equal(cgResult.data.items[0].image, cgPhotos[0]);
  assert.equal(cg.runs.length, 1);
});

test("unsafe or unrelated media never become product gallery slides, even when the cover is missing", async () => {
  const cdn = "https://cbu01.alicdn.com/";
  const unrelated = cdn + "private-tag.jpg";
  const row = {
    ...listing, imageUrl: "http://cbu01.alicdn.com/a.jpg", avatar: unrelated, inputImage: unrelated,
    details: { supplier: { image: unrelated }, recommendedProducts: [{ image: unrelated }] },
    images: [
      "https://cbu01.alicdn.com.invalid/a.jpg", "https://user:password@cbu01.alicdn.com/a.jpg",
      "https://cbu01.alicdn.com:443/test.png", "https://invalid.com\\@cbu01.alicdn.com/a.jpg",
      "https://cbu01.alicdn.com/logo.jpg", "https://cbu01.alicdn.com/avatars/avatar.png",
      "data:image/jpeg;base64,123", "https://cdnimg.chinagoods.com/test.jpg",
      cdn + "image.svg", cdn + "demo.mp4", cdn + "upload%3Fprivate-tag.jpg",
      { type: "video", url: unrelated }, { role: "supplier", src: unrelated },
      { offerId: "123456799", imageUrl: unrelated }, { product_id: "123456799", src: unrelated },
      { offer_id: { toString: false }, imageUrl: unrelated }, {}, null,
    ],
  };
  const f = fixture({ rows: [row] });
  const blank = (await f.post(keyword)).data.items[0];
  assert.equal(blank.image, null);
  assert.deepEqual(blank.images, []);
  row.images.push(cdn + "single.jpg#private-tag", cdn + "single.jpg?tracking=private-tag");
  const single = (await f.post(keyword)).data.items[0];
  assert.deepEqual(single.images, [cdn + "single.jpg"]);
  assert.equal(single.image, single.images[0]);
  row.images.push(...Array.from({ length: 20 }, (_, i) => cdn + "extra-" + i + ".jpg"));
  const full = (await f.post(keyword)).data.items[0];
  assert.equal(full.images.length, 12);
  assert.equal(full.images[11], cdn + "extra-10.jpg");
});
