import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { searchStaffMarket, createMarketClient, MARKET_IDS, MARKET_NAMES, isMarket, marketplaceLabel } from "../src/lib/marketApi.ts";
for (const path of ["../app/marketplace/[marketplace].tsx", "../app/(tabs)/markets.tsx", "../app/search/index.tsx",
  "../src/components/home/SearchStudio.tsx", "../src/components/home/SearchResults.tsx"]) {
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

// Private Expo preview uses only the current signed-in staff session and one
// selected market. These requests are fixtures and never consume credits.
const creds = { url: "https://athkmrvsaijwgsyvwrbp.supabase.co", anonKey: "test", accessToken: "test-session" };
const bag = { market: "alibaba", kind: "text", text: "bag" };
let requests = 0;
const live = async (url, init) => {
  requests++;
  assert.equal(url, creds.url + "/functions/v1/marketplace-pilot");
  assert.equal(init.headers.Authorization, "Bearer test-session");
  assert.equal(init.headers.apikey, "test");
  assert.equal(init.redirect, "error");
  assert.equal(init.credentials, "omit");
  assert.deepEqual(JSON.parse(init.body), { action: "search", market: "alibaba", kind: "text", query: "bag" });
  return Response.json({ ok: true, items: [{ id: "1234567", market: "alibaba", title: "Bag", currency: "USD",
    indicativeFrom: 1.64, image: "https://s.alicdn.com/bag.jpg", url: "https://www.alibaba.com/product-detail/Bag_1234567.html" }] });
};
const pilot = (value, fixture = live) => searchStaffMarket(value, creds, undefined, fixture);
for (const market of ["auto", "yiwugo", "other"]) await assert.rejects(pilot({ ...bag, market }), /choose_market/);
for (const text of ["", "a".repeat(91), "file:///photo.jpg"]) await assert.rejects(pilot({ ...bag, text }), /invalid_keyword/);
for (const text of ["https://fakealibaba.com/x", "https://www.alibaba.com@invalid.com/x", "https://chinagoods.com/product/1"])
  await assert.rejects(pilot({ ...bag, kind: "link", text }), /invalid_search/);
await assert.rejects(pilot({ ...bag, kind: "photo" }), /invalid_keyword/);
await assert.rejects(searchStaffMarket(bag, creds, controller.signal, live), /cancelled/);
for (const patch of [{ accessToken: "" }, { url: "https://market.test" }])
  await assert.rejects(searchStaffMarket(bag, { ...creds, ...patch }, undefined, live), /staff_session/);
assert.equal(requests, 0);
const source = (await pilot(bag)).sources[0];
assert.equal(requests, 1);
assert.equal(source.items[0].image, "https://s.alicdn.com/bag.jpg");
assert.equal(source.items[0].indicativeFrom, 1.64);
assert.equal(source.state, "results");
assert.equal(source.cached, false);
for (const market of ["1688", "chinagoods", "alibaba"]) {
  const none = await pilot({ ...bag, market }, async (_, init) => {
    assert.equal(JSON.parse(init.body).market, market);
    return Response.json({ ok: true, items: [] });
  });
  assert.equal(none.sources[0].state, "no-match");
}
for (const [market, text] of [["1688", "https://detail.1688.com/offer/1234567.html"], ["alibaba", source.items[0].url]]) {
  await pilot({ text, market: "auto", kind: "link" }, async (_, init) => {
    assert.deepEqual(JSON.parse(init.body), { action: "search", market, kind: "link", query: text });
    return Response.json({ ok: true, items: [] });
  });
}
for (const [status, error, reason] of [[401, "", /staff_session/], [403, "", /permission_denied/], [200, "busy", /busy/],
  [200, "provider_limit", /wait/], [200, "allowance-stop", /wait/], [200, "unverified_result", /unverified_result/],
  [200, "provider_unavailable", /invalid_response/], [503, "", /offline/]]) {
  await assert.rejects(pilot(bag, async () => Response.json({ error }, { status })), reason);
}
await assert.rejects(pilot(bag, async () => Response.json({ ok: true, items: [{ ...source.items[0], market: "1688" }] })), /invalid_response/);
console.log("Passed staff search, single-market routing, thumbnails, access, free limits and provider errors.");
