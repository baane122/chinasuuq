// Run with node --experimental-strip-types scripts/verify-basket-pdf.mjs.
import assert from "node:assert/strict";
import { basketDocument } from "../src/lib/basketPdfTemplate.ts";

const reference = "WA-2026-08139";
const photo = "/9j/AA==";
const line = (title, quantity, each, amount) =>
  ({ title, quantity, each, amount, source: "1688", variant: "", image: "https://example.invalid/item.webp" });
const draft = {
  title: "Quote request", so: false, city: "Hargeisa", method: "Air", mode: "air",
  freight: null, note: "Please confirm stock.", notice: "Fee on goods only.", pieces: 38,
  subtotalWithFee: "$297.49",
  lines: [
    line("Solar Garden Lights 4-Pack", 20, "$5.76", "$115.15"),
    line("Silicone Kitchen Utensil Set", 16, "$8.33", "$133.33"),
    line("Wireless Earbuds Pro", 2, "$13.48", "$26.97"),
  ],
  rows: [["Goods", "$275.45"], ["Service fee", "$22.04"], ["Est. freight", "By quote"], ["Est. total", "By quote"]],
};

const quote = basketDocument(draft, reference, draft.lines.map(() => photo), photo);
assert.equal(quote.match(/<img /g).length, 4);
assert.equal(quote.match(/src="data:image\/jpeg;base64,/g).length, 4);
for (const value of [reference, "38 pieces", "Service fee", "$22.04", "$275.45", "$297.49", "By quote"]) {
  assert.ok(quote.includes(value), value);
}
assert.doesNotMatch(quote.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ""), /%|\$500\.01|\$2,000\.01/);
assert.match(quote, /class="amount key"><span>Goods \+ fee<\/span><b>\$297\.49/);
assert.doesNotMatch(quote, /https?:\/\/|file:\/\//);

const estimate = basketDocument({
  ...draft, so: true, freight: 1234, method: "Bad", mode: "sea",
  title: "Qiyaasta dalabka", rows: [...draft.rows.slice(0, 2), ["Rarista", "$12.34"], ["Wadarta", "$309.83"]],
}, reference, []);
assert.match(estimate, /<html lang="so">/);
assert.match(estimate, /class="amount key"><span>Wadarta<\/span><b>\$309\.83/);
assert.ok(estimate.includes("38 xabbo"));

const attack = '"><script>alert(42)</script>';
const large = basketDocument({
  ...draft, lines: Array.from({ length: 80 }, (_, i) =>
    ({ ...draft.lines[0], title: "Product " + i, variant: attack, source: attack })),
  pieces: 1600, city: attack, note: attack, notice: attack, title: attack,
}, attack, [attack, photo, "file:///image.jpg", "https://example.invalid", "/9j/" + "A".repeat(96000)], attack);
assert.equal(large.match(/<td class="art">/g).length, 80);
assert.equal(large.match(/class="fallback"/g).length, 79);
assert.match(large, /Product 79/);
assert.match(large, /&lt;script&gt;/);
assert.doesNotMatch(large, /<script|https?:\/\/|file:\/\//i);
console.log("Quote PDF template passed bilingual totals, embedded-only images, input escaping and 80-line fallback checks.");
