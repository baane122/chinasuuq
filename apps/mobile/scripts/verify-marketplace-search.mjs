import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createMarketClient, MARKET_IDS, MARKET_NAMES, isMarket, marketplaceLabel } from "../src/lib/marketApi.ts";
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
