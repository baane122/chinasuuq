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
const boot = compileFunction(source, ["exports", "require", "Deno", "fetch"], { filename: entry.pathname });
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
      if (name === "marketplace_customer_admit") return { data: { allowed: !options.denied, hit: options.hit ?? null } };
      if (name === "marketplace_customer_store") return { data: true };
      if (name === "marketplace_worker_credential" && args.p_provider === "apify") return { data: "provider-only" };
      if (name === "marketplace_pilot_meter" && ["read", "reserve"].includes(args.p_action)) {
        const decision = options.decision ?? (args.p_action === "read" ? "read" : "reserved");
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
    return Response.json(options.rows ?? [listing], { status: options.status ?? 201 });
  }
  let handle;
  boot({}, id => id === "jsr:@supabase/supabase-js@2" ? { createClient: () => db } : local(id), {
    env: { get: name => env[name] }, serve: callback => { handle = callback; },
  }, fetch);
  async function post(body, override = {}) {
    const req = new Request(origin + "/functions/v1/marketplace-search", {
      method: "POST", headers: { ...headers, ...override }, body: JSON.stringify(body),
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
  const stopped = fixture({ decision: "stopped", hit: { items: data.items, fetchedAt: data.fetchedAt } });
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
  for (const status of [402, 429, 500]) {
    const f = fixture({ status });
    const { data } = await f.post(keyword);
    assert.equal(data.error, status === 500 ? "provider_unavailable" : "provider_limit");
    assert.equal(f.runs.length, status === 500 ? 2 : 1);
    assert.deepEqual(f.rpc.filter(r => r.p_action === "reserve").map(r => r.p_units), [4000]);
    assert.ok(f.runs.every(({ u }) => u.pathname.includes("1688")));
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
