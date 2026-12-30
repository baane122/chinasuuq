import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as pricing from "../src/lib/basketPricing.ts";

const { outputText } = ts.transpileModule(readFileSync(new URL("../src/lib/basketReview.ts", import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const boundary = {
  "@/lib/somaliaPicks": { listingMedia: () => ({ photos: ["https://catalog.invalid/item.jpg"], pick: { image: 14 } }) },
  "@/lib/shipping": { knownWeightKg: () => null },
  "@/lib/utils": { formatUSD: n => "$" + n.toFixed(2), WHATSAPP_NUMBER: "10000000000" },
  "@/lib/basketPricing": pricing,
};
const api = {};
new Function("exports", "require", outputText)(api, name => boundary[name]);
const items = [[38, 20], [55, 16], [89, 2]].map(([price, quantity], i) => ({
  id: String(i), quantity, price_cny_snapshot: price,
  product: { title_english: "Item " + i, marketplace: i === 1 ? "taobao" : "1688" },
}));
const config = {version: 1, basket: {en: "Hello! {items} • {total}", so: "Salaan! {items} • {total}"}};
const ref = "WA-2026-08139";
for (const so of [false, true]) {
  const review = api.reviewBasket(items, 6.6, "Hargeisa", "air", so ? "so" : "en", {goods:27545, fee:2204});
  assert.equal(review.pieces, 38);
  assert.deepEqual(review.lines[0].imageOptions, ["https://catalog.invalid/item.jpg", 14]);
  const template = api.publishedBasketCopy(config, so);
  const { url, shortened } = api.basketLink(review, ref, template);
  assert.equal(shortened, false);
  const text = new URL(url).searchParams.get("text");
  for (const value of [ref, so ? "Salaan!" : "Hello!", "Hargeisa", "16 × Item 1", "$275.45", so ? "Khidmadda" : "Service fee", "$22.04", "$297.49"]) {
    assert.ok(text.includes(value), value);
  }
  assert.deepEqual(review.rows[1], [so ? "Khidmadda" : "Service fee", "$22.04"]);
  assert.doesNotMatch(text, /%|\$500\.01|\$2,000\.01/);
  assert.doesNotMatch(text, /[{}]|https?:|file:|catalog.invalid/);
  const many = api.basketLink({...review, lines: Array(80).fill(review.lines[0])}, ref, template);
  assert.ok(many.shortened && many.url.length <= 1850);
  assert.match(decodeURIComponent(many.url), /PDF/);
}
const mixed = api.reviewBasket(items.map((item,i) => ({
  ...item, selected_options: {ID:String(120000 + i), Unit:i ? "pairs" : "cartons"},
  product: {...item.product, market_order: {unit:i ? "pairs" : "cartons"}},
})), 6.6, "Hargeisa", "air", "en", {goods:27545,fee:2204});
const supplierMessage = new URL(api.basketLink(mixed,ref).url).searchParams.get("text");
for (const value of ["Order request", "3 products", "cartons", "pairs", "120000"]) assert.ok(supplierMessage.includes(value));
assert.doesNotMatch(supplierMessage, /38 pieces/);
for (const en of ["{address} {items}", "{total}", "{items}" + "a".repeat(600)]) {
  assert.equal(api.publishedBasketCopy({version: 1, basket: {en}}, false), undefined);
}
console.log("WhatsApp drafts passed bilingual templates, mobile photos, tiered totals and large-cart fallback checks.");
