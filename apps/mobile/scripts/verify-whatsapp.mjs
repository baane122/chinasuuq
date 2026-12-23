import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as templates from "../src/api/whatsappTemplates.ts";
import { createPublicationSource } from "../src/api/publication.ts";
import { WHATSAPP_LINK } from "../src/lib/constants.ts";
import { WHATSAPP_NUMBER } from "../src/lib/utils.ts";

const { defaultTemplates, templatesSchema, productText, basketText } = templates;
const custom = templatesSchema.parse({
  ...defaultTemplates, order: { en: "{reference}", so: "{reference}" },
  basket: { en: "BASKET {total}\n{items}", so: "DALABKA {items}" },
  product: { en: "PRICE {product}", so: "QIIME {product}" },
});
assert.equal(custom.order, undefined);
for (const [key, value] of [
  ["basket", "missing items {total}"], ["basket", "{items} {phone}"], ["product", "missing product"],
  ["product", "{{product}}"], ["support", " "], ["support", "x".repeat(601)], ["support", "{order}"],
  ["support", "Hello }"], ["product", "{product} {items}"],
]) {
  for (const language of ["en", "so"]) {
    assert.equal(templatesSchema.safeParse({
      ...custom, [key]: { ...custom[key], [language]: value },
    }).success, false);
  }
}
assert.ok(templatesSchema.safeParse({ ...custom, support: { en: "a".repeat(600), so: "Soo dhowow" } }).success);
assert.equal(productText(custom.product.so, "$& {product}"), "QIIME $& {product}");
assert.equal(basketText(custom.basket.en, "$& {total}", "$7"), "BASKET $7\n$& {total}");
const memory = new Map();
let row = { value: custom };
const source = createPublicationSource("messages", defaultTemplates, templatesSchema, {
  async getItem(key) { return memory.get(key); },
  async setItem(key, value) { memory.set(key, value); },
}, async () => row);
assert.deepEqual(await source.refresh(), custom);
row = { value: { ...custom, product: { en: "bad" } } };
assert.deepEqual(await source.refresh(), custom);
row = null;
assert.deepEqual(await source.refresh(), defaultTemplates);
console.log("  ok   bilingual templates, staff separation, 600-character limit, tokens, fallback and reset");

// Execute the checked-in mobile helpers with native modules stubbed out.
function load(file, mocks) {
  const code = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, (key) => mocks[key] ?? {});
  return exports;
}
const { basketLink } = load("src/lib/basketReview.ts", {
  "@/api/whatsappTemplates": templates, "@/lib/utils": { WHATSAPP_NUMBER },
});
const review = {
  title: "Basket estimate", so: false, city: "Hargeisa", method: "Air",
  lines: [{ title: "Bag {total} & case", quantity: 2, amount: "$20", variant: "Red", source: "1688" }],
  rows: [["Goods", "$20"], ["Fee", "$3"], ["Freight", "$4"], ["Est. total", "$27"]],
  note: "Unpaid draft", phone: "DO NOT SEND", wallet: "DO NOT SEND",
};
function message(url) {
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://wa.me/8615277074143");
  assert.deepEqual([...parsed.searchParams.keys()], ["text"]);
  return parsed.searchParams.get("text");
}
const result = basketLink(review, "WA-1234", custom.basket.en);
const body = message(result.url);
assert.equal(result.shortened, false);
for (const part of ["WA-1234", "Hargeisa · Air", "BASKET $27", "2 × Bag {total} & case", "$20",
  "1688 · Red", "Fee  $3", "Freight  $4", "Unpaid draft"]) assert.ok(body.includes(part));
assert.ok(!body.includes("DO NOT SEND"));
const oversized = basketLink(review, "WA-1234", "⭐".repeat(590) + "{items}");
assert.ok(oversized.url.length <= 1850);
assert.match(message(oversized.url), /2 × Bag/);
const huge = basketLink({ ...review, lines: Array(100).fill(review.lines[0]) }, "WA-1234", custom.basket.en);
assert.equal(huge.shortened, true);
assert.ok(huge.url.length <= 1850);
assert.match(message(huge.url), /100 lines .*PDF/);
assert.match(message(huge.url), /BASKET \$27/);

const { useWhatsAppTemplates } = load("src/api/useWhatsAppTemplates.ts", {
  react: { useState: () => [custom], useMemo: (fn) => fn(), useCallback: (fn) => fn },
  "expo-router": { useFocusEffect() {} }, "@/lib/constants": { WHATSAPP_LINK },
  "./publication": { createPublicationSource }, "./whatsappTemplates": templates,
});
assert.equal(message(useWhatsAppTemplates("en").productLink("Watch &phone=2 #3")), "PRICE Watch &phone=2 #3");
assert.equal(message(useWhatsAppTemplates("so").supportLink("CS-5678")), custom.support.so + "\n\nCS-5678");
console.log("  ok   fixed recipient, product details, order reference, basket totals, URL length and PDF fallback");
