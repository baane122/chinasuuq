// Run the actual routing and product identity functions in Node without Metro.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { MARKETPLACE_REGISTRY, marketplaceBySlug, marketplaceEntry, searchUrlFor } from "../src/config/marketplaceRegistry.ts";

const registryUrl = new URL("../src/config/marketplaceRegistry.ts", import.meta.url);

// EAS can build the mobile workspace alone. In the monorepo the storefront
// and app must use the same original artwork, including the wordmark.
const mobile = new URL("../", import.meta.url);
const websiteLogo = new URL("../web/public/images/logo/chinasuuq-logo.jpg", mobile);
const mobileLogo = readFileSync(new URL("assets/images/logo.jpg", mobile));
if (existsSync(websiteLogo)) {
  assert.ok(mobileLogo.equals(readFileSync(websiteLogo)), "Mobile logo differs from storefront artwork");
}
const signature = readFileSync(new URL("src/components/ui/BrandSignature.tsx", mobile), "utf8");
assert.match(signature, /require\("\.\.\/\.\.\/\.\.\/assets\/images\/logo\.jpg"\)/);
const { expo } = JSON.parse(readFileSync(new URL("app.json", mobile), "utf8"));
const splash = expo.plugins.find(p => p[0] === "expo-splash-screen")[1];
for (const [file, width, height, colorType] of [
  [expo.icon, 1024, 1024, 2], // Opaque RGB for iOS
  [expo.android.adaptiveIcon.foregroundImage, 1024, 1024, 6], // Transparent padding
  [splash.image, 640, 571, 2],
]) {
  const png = readFileSync(new URL(file, mobile));
  assert.equal(png.toString("ascii", 1, 4), "PNG", file);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [width, height, colorType], file);
}

const parser = readFileSync(new URL("../src/lib/productLink.ts", import.meta.url), "utf8")
  .replace("../config/marketplaceRegistry", registryUrl.href);
const { detectProductLink } = await import("data:text/javascript;base64," +
  Buffer.from(stripTypeScriptTypes(parser)).toString("base64"));

const fixtures = [
  ["1688", "https://detail.1688.com/offer/12345678.html?id=222222"],
  ["taobao", "https://item.taobao.com/item.htm?id=12345678"],
  ["taobao", "https://detail.tmall.com/item.htm?id=12345678"],
  ["yiwugo", "https://www.yiwugo.com/product/detail/12345678.html"],
  ["chinagoods", "https://www.chinagoods.com/product/detail/12345678"],
  ["dollarstore", "https://www.huolangjun666.com/#/goods/detail?id=12345678"],
];
assert.deepEqual(new Set(fixtures.map(([store]) => store)), new Set(Object.keys(MARKETPLACE_REGISTRY)));
for (const [store, url] of fixtures) {
  const listing = detectProductLink(url);
  assert.equal(listing?.sourceId, "12345678", url);
  assert.equal(listing?.marketplaceId, store);
  assert.equal(marketplaceEntry(store, url), url);
  assert.equal(detectProductLink(MARKETPLACE_REGISTRY[store].baseUrl), null);
  assert.equal(marketplaceEntry(store, "https://example.invalid/?redirect=" + url), MARKETPLACE_REGISTRY[store].baseUrl);
}
assert.equal(marketplaceBySlug("unknown"), null);
assert.equal(marketplaceBySlug("constructor"), null);
assert.equal(marketplaceEntry("1688", fixtures[1][1]), MARKETPLACE_REGISTRY["1688"].baseUrl);
for (const host of ["1688.com.example.invalid", "taobao.com@other.invalid", "notyiwugo.com"]) {
  assert.equal(detectProductLink("https://" + host + "/product/12345678"), null);
}
for (const store of ["taobao", "1688"]) {
  const query = "bags & 包";
  const url = new URL(searchUrlFor(store, query));
  assert.ok([...url.searchParams.values()].includes(query));
}
for (const store of ["yiwugo", "chinagoods", "dollarstore"]) {
  assert.equal(searchUrlFor(store, "coffee"), MARKETPLACE_REGISTRY[store].baseUrl);
}
const icons = new URL("../assets/icons/", import.meta.url);
const categoryArt = readFileSync(new URL("../src/components/home/categoryIllustration.ts", import.meta.url), "utf8");
const categoryChips = readFileSync(new URL("../src/components/home/CategoryChips.tsx", import.meta.url), "utf8");
const home = readFileSync(new URL("../app/(tabs)/home.tsx", import.meta.url), "utf8");
const categoryAssets = [...categoryArt.matchAll(/require\("\.\.\/\.\.\/\.\.\/assets\/hargeisa\/([^"]+\.webp)"\)/g)];
assert.ok(categoryAssets.length >= 12, "current category artwork is present");
for (const [,file] of categoryAssets) {
  const data=readFileSync(new URL("../assets/hargeisa/"+file, import.meta.url));
  assert.equal(data.toString("ascii",8,12),"WEBP",file);
}
assert.match(categoryChips,/categoryIllustration/);
assert.match(categoryChips,/categoryLabel/);
assert.match(home,/categories=\{browse.categories\}/);
assert.match(home,/pathname: "\/search", params: \{ marketplace: market \}/);
const files = readdirSync(icons).filter(file => file.endsWith(".webp"));
assert.ok(files.length >= 32);
for (const file of files) {
  const data = readFileSync(new URL(file, icons));
  assert.equal(data.toString("ascii", 8, 12), "WEBP", file);
  assert.equal(data.toString("ascii", 12, 16), "VP8X", file);
  assert.ok(data[20] & 16, file + " needs alpha");
  assert.equal(data.readUIntLE(24, 3) + 1, 240, file);
  assert.equal(data.readUIntLE(27, 3) + 1, 240, file);
}
console.log("Shopping checks passed for all stores, categories and " + files.length + " transparent icons.");
