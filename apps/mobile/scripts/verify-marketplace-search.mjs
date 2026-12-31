import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { availableCustomerPhotoMarkets, searchCustomerPhoto, searchCustomerMarket, createMarketClient, MARKET_IDS, MARKET_NAMES, isMarket, marketplaceLabel } from "../src/lib/marketApi.ts";
for (const path of ["../app/marketplace/[marketplace].tsx", "../app/(tabs)/markets.tsx", "../app/search/index.tsx",
  "../src/components/home/SearchCamera.tsx", "../src/components/home/SearchStudio.tsx", "../src/components/home/SearchResults.tsx"]) {
  const code = readFileSync(new URL(path,import.meta.url),"utf8");
  assert.doesNotMatch(code,/\bWebView\b|react-native-webview|Linking\.openURL|window\.open\(/);
}
assert.deepEqual(MARKET_IDS, ["1688","alibaba","yiwugo","chinagoods"]);
for (const id of MARKET_IDS) assert.ok(MARKET_NAMES[id] && isMarket(id));
assert.equal(isMarket("taobao"),false);
assert.equal(isMarket("dollarstore"),false);
assert.equal(marketplaceLabel("taobao"),"Taobao"); // old records remain readable.
for(const file of ["HeroBanner","MarketCard","ShopByCategory","SmartAddSheet"]) {
  assert.ok(!existsSync(new URL("../src/components/home/"+file+".tsx",import.meta.url)), file+" is retired");
}
const shim=readFileSync(new URL("../app/marketplace/[marketplace].tsx",import.meta.url),"utf8");
assert.doesNotMatch(shim,/import StaffMarketplaceBrowser/);
assert.match(shim,/pathname: "\/search"/);
const staff=readFileSync(new URL("../app/staff/browser/[marketplace].tsx",import.meta.url),"utf8");
assert.match(staff,/if \(!user \|\| !isStaffRole\(user.role\)\) return <Redirect/);
assert.match(staff,/<StaffMarketplaceBrowser/);
for (const file of ["../src/components/home/MarketStrip.tsx","../src/components/product/PickDetail.tsx"]) {
  const code=readFileSync(new URL(file,import.meta.url),"utf8");
  assert.doesNotMatch(code,/pathname: "\/marketplace\//);
  assert.match(code,/pathname: "\/search"/);
}
for (const value of ["", "https://user:pass@test.invalid", "https://test.invalid/a", "http://test.invalid", "https://test.invalid?secret=1"]) {
  assert.equal(createMarketClient(value).configured,false);
}
let calls = 0;
const stub = createMarketClient("https://market.test",async (url, init)=>{
  calls++;
  assert.equal(init.credentials,"omit");
  assert.equal(init.redirect,"error");
  assert.equal(init.headers["X-ChinaSuuq-Client"],"mobile-v1");
  if (url.endsWith("/session")) return Response.json({token:"a".repeat(48)});
  assert.equal(init.headers.Authorization,"Bearer "+"a".repeat(48));
  if (calls===2) return new Response("",{status:403});
  const item = {market:"1688",id:"12345678",title:"Tote",currency:"CNY",image:"https://fakealicdn.com/image.jpg",url:"https://user@1688.com"};
  return Response.json({kind:"text",sources:[{market:"1688",state:"results",items:[item],cached:false}]});
});
await assert.rejects(stub.search({market:"auto",photo:"data:image/jpeg;base64,abcd"}),/invalid_photo/);
const controller=new AbortController();controller.abort();
await assert.rejects(stub.search({market:"auto",text:"bag"},controller.signal),/cancelled/);
assert.equal(calls,0);
const found=await stub.search({market:"1688",text:"bag"});
assert.equal(calls,4);
assert.equal(found.sources[0].items[0].image,null);
assert.equal(found.sources[0].items[0].url,null);
await assert.rejects(stub.search({market:"alibaba",text:"bag"}),/invalid_response/);
console.log("Passed route, consent, cancellation, origin, renewal and response checks.");

// All shoppers use the same public project key, independently of sign-in.
// Injected responses exercise the real transport without using search credits.
const endpoint = { url: "https://athkmrvsaijwgsyvwrbp.supabase.co", anonKey: "test" };
function checkRequest(url, init) {
  assert.equal(url, endpoint.url + "/functions/v1/marketplace-search");
  assert.equal(init.method, "POST");
  assert.equal(init.redirect, "error");
  assert.equal(init.credentials, "omit");
  assert.deepEqual(init.headers, { "Content-Type": "application/json", apikey: "test", Authorization: "Bearer test" });
}
const bag = { market: "alibaba", kind: "text", text: "bag" };
let requests = 0;
const live = async (url, init) => {
  requests++;
  checkRequest(url, init);
  assert.deepEqual(JSON.parse(init.body), { action: "search", market: "alibaba", kind: "text", query: "bag" });
  return Response.json({ ok: true, items: [{ id: "1234567", market: "alibaba", title: "Bag", currency: "USD",
    indicativeFrom: 1.64, image: "https://s.alicdn.com/bag.jpg", url: "https://www.alibaba.com/product-detail/Bag_1234567.html" }] });
};
const customerSearch = (value, fixture = live) => searchCustomerMarket(value, endpoint, undefined, fixture);
for (const market of ["auto", "yiwugo", "other"]) await assert.rejects(customerSearch({ ...bag, market }), /choose_market/);
for (const text of ["", "a".repeat(91), "file:///photo.jpg"]) await assert.rejects(customerSearch({ ...bag, text }), /invalid_keyword/);
for (const text of ["https://fakealibaba.com/x", "https://www.alibaba.com@invalid.com/x", "https://chinagoods.com/product/1"])
  await assert.rejects(customerSearch({ ...bag, kind: "link", text }), /invalid_search/);
await assert.rejects(customerSearch({ ...bag, kind: "photo" }), /invalid_keyword/);
await assert.rejects(searchCustomerMarket(bag, endpoint, controller.signal, live), /cancelled/);
for (const patch of [{ anonKey: "" }, { url: "https://market.test" }])
  await assert.rejects(searchCustomerMarket(bag, { ...endpoint, ...patch }, undefined, live), /service_unavailable/);
assert.equal(requests, 0);
const source = (await customerSearch(bag)).sources[0];
assert.equal(requests, 1);
assert.equal(source.items[0].image, "https://s.alicdn.com/bag.jpg");
assert.equal(source.items[0].indicativeFrom, 1.64);
assert.equal(source.state, "results");
assert.equal(source.cached, false);
for (const market of ["1688", "chinagoods", "alibaba"]) {
  const none = await customerSearch({ ...bag, market }, async (_, init) => {
    assert.equal(JSON.parse(init.body).market, market);
    return Response.json({ ok: true, items: [] });
  });
  assert.equal(none.sources[0].state, "no-match");
}
for (const [market, text] of [["1688", "https://detail.1688.com/offer/1234567.html"], ["alibaba", source.items[0].url]]) {
  await customerSearch({ text, market: "auto", kind: "link" }, async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), { action: "search", market, kind: "link", query: text });
    return Response.json({ ok: true, items: [] });
  });
}
for (const [status, error, reason] of [[401, "", /service_unavailable/], [403, "", /service_unavailable/], [200, "busy", /busy/],
  [200, "provider_limit", /wait/], [200, "allowance-stop", /wait/], [200, "unverified_result", /unverified_result/],
  [200, "provider_unavailable", /service_unavailable/], [503, "", /service_unavailable/],
  [429, "", /wait/], [400, "invalid_keyword", /invalid_keyword/], [400, "invalid_link", /invalid_search/]]) {
  await assert.rejects(customerSearch(bag, async () => Response.json({ error }, { status })), reason);
}
await assert.rejects(customerSearch(bag, async () => Response.json({ ok: true, items: [{ ...source.items[0], market: "1688" }] })), /invalid_response/);
const shoes = { market: "1688", kind: "text", text: "  shoes " };
const shoesItem = { market: "1688", id: "12345678", title: "Shoes", currency: "CNY", minimum: 2,
  image: "https://cbu01.alicdn.com/one.jpg", url: "https://detail.1688.com/offer/12345678.html" };
const fetchedAt = "2026-12-30T01:23:45.000Z";
const shoppers = [endpoint, { ...endpoint, accessToken: "customer-session" }, { ...endpoint, accessToken: "staff-session" }];
for (const shopper of shoppers) {
  const result = await searchCustomerMarket({ ...shoes, action: "stop", role: "admin" }, shopper, undefined,
    async (url, init) => {
      checkRequest(url, init);
      assert.deepEqual(JSON.parse(init.body), { action: "search", kind: "text", market: "1688", query: "shoes" });
      return Response.json({ ok: true, items: [shoesItem], cached: true, fetchedAt });
    });
  assert.deepEqual(result.sources, [{ market: "1688", state: "results", items: [shoesItem], cached: true, fetchedAt }]);
}
for (const payload of [{ items: Array(4).fill(shoesItem) }, { cached: "true" }, { fetchedAt: "yesterday" }]) {
  await assert.rejects(customerSearch(shoes, async () => Response.json({ ok: true, items: [], ...payload })), /invalid_response/);
}
const namedShoe = { ...shoesItem, title: "Running shoes", originalTitle: "跑步鞋" };
const namedResponse = originalTitle => customerSearch(shoes, async () =>
  Response.json({ ok: true, items: [{ ...namedShoe, originalTitle }] }));
assert.deepEqual((await namedResponse(namedShoe.originalTitle)).sources[0].items[0], namedShoe);
for (const invalid of [{}, " ", "鞋".repeat(513)]) await assert.rejects(namedResponse(invalid), /invalid_response/);
const link = { market: "auto", kind: "link", text: shoesItem.url };
await assert.rejects(customerSearch(link, async () => Response.json({ ok: true, items: [shoesItem, shoesItem] })), /invalid_response/);
const cachedLink = await customerSearch(link, async () => Response.json({ ok: true, items: [shoesItem], cached: true, fetchedAt }));
assert.equal(cachedLink.sources[0].fetchedAt, fetchedAt);
assert.equal(cachedLink.sources[0].cached, true);
console.log("Passed guest, customer and staff routing for shoes on 1688, public headers, cache, quotas and provider errors.");

// Synthetic JPEG-shaped bytes only. All requests below use injected fixtures.
const synthetic = bytes => {
  const body = Buffer.alloc(bytes);
  body.set([0xff, 0xd8, 0xff]);
  body.set([0xff, 0xd9], bytes - 2);
  return "data:image/jpeg;base64," + body.toString("base64");
};
const photoRequest = { market: "alibaba", photo: synthetic(64), consent: true };
// Simulate an unresponsive connection without actually holding the test open.
const delays = [];
const stalled = async (_, { signal }) => new Promise((_, reject) => {
  signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
});
const originalTimeout = globalThis.setTimeout;
try {
  globalThis.setTimeout = (fn, ms) => {
    delays.push(ms);
    return originalTimeout(fn, 0);
  };
  await assert.rejects(customerSearch(shoes, stalled), /search_timeout/);
  await assert.rejects(customerSearch(link, stalled), /search_timeout/);
  await assert.rejects(searchCustomerPhoto(photoRequest, endpoint, undefined, stalled), /search_timeout/);
  await assert.rejects(availableCustomerPhotoMarkets(endpoint, undefined, stalled), /search_timeout/);
} finally {
  globalThis.setTimeout = originalTimeout;
}
assert.deepEqual(delays, [24_000, 24_000, 36_000, 12_000]);
const photoPosts = [];
const reply = (data, status = 200) => async (url, init) => {
  checkRequest(url, init);
  photoPosts.push(JSON.parse(init.body));
  return Response.json(data, { status });
};
const never = async () => assert.fail("Unexpected network call");
for (const market of ["auto", "yiwugo", "unknown", undefined]) {
  await assert.rejects(searchCustomerPhoto({ ...photoRequest, market }, endpoint, undefined, never), /choose_market/);
}
for (const consent of [false, undefined, "true"]) {
  await assert.rejects(searchCustomerPhoto({ ...photoRequest, consent }, endpoint, undefined, never), /invalid_photo/);
}
for (const photo of [undefined, "", "file:///camera.jpg", "data:image/png;base64,AAAA", synthetic(31),
  synthetic(1048577), synthetic(64).replace("AAAA", "****")]) {
  await assert.rejects(searchCustomerPhoto({ ...photoRequest, photo }, endpoint, undefined, never), /invalid_photo/);
}
for (const bad of [{ url: "https://athkmrvsaijwgsyvwrbp.supabase.co.invalid" }, { anonKey: "" }, { url: "https://market.test" }]) {
  const invalid = { ...endpoint, ...bad };
  await assert.rejects(availableCustomerPhotoMarkets(invalid, undefined, never), /service_unavailable/);
  await assert.rejects(searchCustomerPhoto(photoRequest, invalid, undefined, never), /service_unavailable/);
}
await assert.rejects(availableCustomerPhotoMarkets(endpoint, controller.signal, never), /cancelled/);
await assert.rejects(searchCustomerPhoto(photoRequest, endpoint, controller.signal, never), /cancelled/);
const available = await availableCustomerPhotoMarkets(endpoint, undefined,
  reply({ ok: true, markets: ["alibaba", "auto", "yiwugo", "alibaba", "1688", "chinagoods", "other"] }));
assert.deepEqual(available, ["1688", "alibaba", "chinagoods"]);
assert.deepEqual(photoPosts, [{ action: "photo-markets" }]);
await assert.rejects(availableCustomerPhotoMarkets(endpoint, undefined, reply({ ok: true, markets: "alibaba" })), /invalid_response/);
assert.deepEqual(await availableCustomerPhotoMarkets(endpoint, undefined, reply({ ok: true, markets: [] })), []);
const photoResults = Array.from({ length: 5 }, (_, i) => ({ ...source.items[0], id: String(123450 + i) }));
for (const market of available) {
  const query = { ...photoRequest, market };
  const items = photoResults.map(row => ({ ...row, market }));
  const response = await searchCustomerPhoto({ ...query, text: "should be omitted", uri: "file:///private" },
    endpoint, undefined, reply({ ok: true, items }));
  assert.deepEqual(photoPosts.at(-1), { action: "search-photo", ...query });
  assert.equal(response.kind, "photo");
  assert.equal(response.sources.length, 1);
  assert.equal(response.sources[0].market, market);
  assert.equal(response.sources[0].items.length, 5);
}
const noPhotos = await searchCustomerPhoto({ ...photoRequest, photo: synthetic(1048576) }, endpoint, undefined, reply({ ok: true, items: [] }));
assert.equal(noPhotos.sources[0].state, "no-match");
for (const items of [[...photoResults, photoResults[0]], [{ ...photoResults[0], market: "1688" }], null]) {
  await assert.rejects(searchCustomerPhoto(photoRequest, endpoint, undefined, reply({ ok: true, items })), /invalid_response/);
}
for (const [status, error, reason] of [
  [401, "", /service_unavailable/], [403, "", /service_unavailable/], [200, "permission_denied", /service_unavailable/],
  [200, "busy", /busy/], [200, "allowance-stop", /wait/], [200, "service_unavailable", /service_unavailable/],
  [429, "", /wait/], [503, "", /service_unavailable/], [500, "", /offline/],
]) {
  const fixture = reply({ error }, status);
  await assert.rejects(availableCustomerPhotoMarkets(endpoint, undefined, fixture), reason);
  await assert.rejects(searchCustomerPhoto(photoRequest, endpoint, undefined, fixture), reason);
}
for (const error of ["invalid_photo", "provider_unavailable", "unverified_result"]) {
  await assert.rejects(searchCustomerPhoto(photoRequest, endpoint, undefined, reply({ error })),
    new RegExp(error === "provider_unavailable" ? "service_unavailable" : error));
}
for (const shopper of shoppers) {
  await availableCustomerPhotoMarkets(shopper, undefined, reply({ ok: true, markets: ["1688"] }));
  assert.deepEqual(photoPosts.at(-1), { action: "photo-markets" });
  const photo = { ...photoRequest, market: "1688" };
  await searchCustomerPhoto({ ...photo, uri: "file:///private", action: "read" }, shopper, undefined,
    reply({ ok: true, items: [shoesItem] }));
  assert.deepEqual(photoPosts.at(-1), { action: "search-photo", ...photo });
}
console.log("Passed public photo preflight, explicit consent, size limits, one-market routing and five-result cap.");

// No service requests. Exercise a delayed supplier, a market change while
// waiting, and the per-term local projection of verified listings.
const { keywordResults, runWithSearchDeadline } = await import("../src/lib/unifiedSearch.ts");
const byMarket = { alibaba: source };
assert.equal(keywordResults(byMarket, "1688"), null);
assert.deepEqual(keywordResults(byMarket, "alibaba").sources, [source]);
const local1688 = { ...source, market: "1688", items: [{ ...source.items[0], market: "1688" }] };
byMarket["1688"] = local1688;
assert.equal(keywordResults(byMarket, "auto").sources.length, 2);
assert.deepEqual(keywordResults(byMarket, "1688").sources, [local1688]);
assert.equal(keywordResults({}, "auto"), null);
assert.equal(keywordResults(byMarket, "yiwugo"), null);
const ignored = () => new Promise(() => {});
const slow = new AbortController();
await assert.rejects(runWithSearchDeadline(slow, ignored, 12), /search_timeout/);
assert.equal(slow.signal.aborted, true);
const change = new AbortController();
let complete;
const pending = runWithSearchDeadline(change, () => new Promise(resolve => { complete = resolve; }));
change.abort();
complete("stale result");
await assert.rejects(pending, /cancelled/);
const ready = new AbortController();
assert.equal(await runWithSearchDeadline(ready, async () => "done"), "done");
assert.equal(ready.signal.aborted, false);
const studio = readFileSync(new URL("../src/components/home/SearchStudio.tsx", import.meta.url), "utf8");
const camera = readFileSync(new URL("../src/components/home/SearchCamera.tsx", import.meta.url), "utf8");
const search = readFileSync(new URL("../app/search/index.tsx", import.meta.url), "utf8");
const markets = readFileSync(new URL("../app/(tabs)/markets.tsx", import.meta.url), "utf8");
assert.doesNotMatch(studio + camera + search + markets, /staff_session|staff access|Manage Roles|Staff preview|Checking marketplaces…|isStaff|marketplace-pilot/i);
assert.doesNotMatch(studio + camera, /getSession\(|access_token/);
assert.match(studio, /searchCustomerMarket\(/);
assert.match(studio + camera, /availableCustomerPhotoMarkets\(/);
assert.match(studio, /searchCustomerPhoto\(/);
assert.match(camera, /checkMarkets\(signal\)/);
assert.equal(camera.match(/\bonSearch\(/g)?.length, 1, "Only the consent action should send a photo");
assert.match(camera, /onPress=.*onSearch\(\{ photo: data, market, consent: true \}\)/);
assert.match(studio, /request.current !== controller/);
assert.match(studio, /busy && !keyword/);
console.log("Verified per-market results, cancellation, late responses, timeout and shared shopper search UI.");

const { createSearchMemory } = await import("../src/lib/unifiedSearch.ts");
let time = Date.parse("2026-12-31T08:00:00Z");
const memory = createSearchMemory(() => time);
const instant = { ...local1688, state: "results", items: [shoesItem], cached: false, fetchedAt: new Date(time).toISOString() };
const save = (key, src = instant, kind = "text") => memory.save(key, { kind, sources: [src] });
save("  Running  Shoes  ");
save("bags");
assert.equal(memory.read("running shoes", "1688").sources[0].cached, true);
assert.equal(memory.read("Running shoes", "1688").sources[0].items[0], shoesItem);
assert.equal(memory.read("running shoes", "alibaba"), null);
assert.equal(memory.read("running shoes", "auto").sources.length, 1);
assert.equal(memory.read("running shoe", "auto"), null);
assert.equal(createSearchMemory().read("bags","auto"), null);
save("photo", instant, "photo");
save("url", instant, "link");
save("empty", { ...instant, items: [] });
save("expired", { ...instant, fetchedAt: new Date(time - 4 * 3600000).toISOString() });
for (const key of ["photo","url","empty","expired"]) assert.equal(memory.read(key, "auto"), null);
save("near expiry", { ...instant, fetchedAt: new Date(time - 4 * 3600000 + 1000).toISOString() });
assert.ok(memory.read("near expiry", "auto"));
time += 60000;
assert.equal(memory.read("near expiry", "auto"), null);
save("running shoes", { ...instant, market:"alibaba" });
assert.equal(memory.read("running shoes", "auto").sources.length, 2);
memory.update("running shoes", { ...instant, items: [{...shoesItem, minimum: 12}] });
assert.equal(memory.read("running shoes","1688").sources[0].items[0].minimum,12);
time += 14 * 60000;
assert.equal(memory.read("running shoes","1688"),null);
assert.equal(memory.read("running shoes","auto").sources.length,1);
for (let i=0; i<24; i++) save("item "+i);
assert.equal(memory.read("running shoes","auto"),null);
assert.ok(memory.read("item 0","auto"));
console.log("Verified account-local keyword cache, distinct sources, expiry, detail updates, eviction, and no photo or link reuse.");

// A supplier gallery belongs to one product. A media lookup must leave the
// price, quantity, seller and title untouched, even for an incomplete detail.
const { mergeListingDetail, listingProduct } = await import("../src/lib/listingCart.ts");
const [cover, backView, side] = ["front", "back", "side"].map(name => "https://s.alicdn.com/@sc04/" + name + ".jpg");
const product = { ...source.items[0], title: "Children's clothing", image: cover, minimum: 50, indicativeFrom: 0.99 };
const galleryReply = (images, image = cover) => async () => Response.json({
  ok: true, items: [{ ...product, image, images, galleryChecked: true }],
});
const first = (await customerSearch(bag, galleryReply([cover, backView, side + "?session=private", cover,
  "http://s.alicdn.com/insecure.jpg", "https://s.alicdn.com.attacker.invalid/b.jpg", "file:///local.jpg",
  "https://s.alicdn.com/avatar.jpg", "https://cdn.chinagoods.com/unrelated.jpg", null, { url: backView }]))).sources[0].items[0];
assert.deepEqual(first.images, [cover, backView, side]);
assert.equal(first.galleryChecked, undefined);
assert.deepEqual(listingProduct(first).images, first.images);
const missingCover = (await customerSearch(bag, galleryReply([backView, side], null))).sources[0].items[0];
assert.equal(missingCover.image, backView);
assert.deepEqual(missingCover.images, [backView, side]);
const lookup = { ...product, title: "Different title", image: backView, images: [side, cover], minimum: 1, indicativeFrom: 1.99 };
const enriched = mergeListingDetail(product, lookup, true);
assert.deepEqual(enriched, { ...product, galleryChecked: true, images: [cover, backView, side] });
assert.equal(enriched.minimum * enriched.indicativeFrom, 49.50);
assert.equal(mergeListingDetail(product, lookup).minimum, 1);
assert.deepEqual(mergeListingDetail(first, { ...product, image: null }).images, first.images);
assert.deepEqual(mergeListingDetail(product, product, true).images, [cover]);
for (const patch of [{id:"8123456"},{market:"1688"},{currency:"CNY"},{url:"https://www.alibaba.com/product-detail/Other_5678123.html"}]) {
  assert.throws(() => mergeListingDetail(product,{ ...lookup, ...patch },true),/unverified_result/);
}
const many = Array.from({length:20},(_,i)=> "https://s.alicdn.com/view-" + i + ".jpg");
assert.equal((await customerSearch(bag, galleryReply(many))).sources[0].items[0].images.length,12);
console.log("Verified product gallery parsing, pricing isolation, single-image fallback, cart and product identity.");
