import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverPlan, coverSQL } from "./catalog-covers.mjs";

const entries = JSON.parse(readFileSync(new URL("../apps/web/src/lib/picksData.json", import.meta.url)))
  .filter(p => p.alias);
const row = (p, i) => ({
  id: "10000000-0000-4000-8000-" + String(i).padStart(12, "0"),
  title_english: p.alias, status: "active", images: [], updated_at: "2026-01-01T00:00:00Z",
});
const products = entries.map(row);
const duplicate = { ...row(entries[0], entries.length), images: [""] };

test("both earbuds records and every exact product alias use the correct WebP bytes", () => {
  const plan = coverPlan([...products, duplicate]);
  assert.equal(plan.length, products.length + 1);
  for (const [index, product] of entries.entries()) {
    const file = new URL("../apps/mobile/assets/picks/" + product.id.slice(5) + ".webp", import.meta.url);
    assert.equal(plan[index].uri, "data:image/webp;base64," + readFileSync(file).toString("base64"));
  }
  assert.equal(plan.at(-1).uri, plan[0].uri);
  assert.deepEqual(plan.at(-1).previous, [""]);
  assert.notEqual(plan.at(-1).id, plan[0].id);
});

test("refuses the whole batch on drift or any existing media", () => {
  for (const change of [
    { status: "draft" }, { title_english: "Wireless Earbuds Pro XL" },
    { images: ["", "https://example.org/photo.jpg"] }, { images: null },
    { image: "cover" }, { source_images: ["photo"] }, { id: "invalid" }, { updated_at: null },
  ]) assert.throws(() => coverPlan([products[0], { ...duplicate, ...change }]));
  assert.throws(() => coverPlan([products[0], products[0]]));
  assert.throws(() => coverPlan([]));
});

test("preview is read only and reversal checks the exact image before restoring", () => {
  const plan = coverPlan([products[0], duplicate]);
  assert.doesNotMatch(coverSQL(plan), /\b(update|delete|insert)\b/i);
  assert.throws(() => coverSQL(plan, "unknown"));
  assert.match(coverSQL(plan, "apply"), /p\.updated_at = m\.stamp/);
  assert.match(coverSQL(plan, "undo"), /p\.images = array\[m\.uri\]/);
  assert.match(coverSQL(plan, "undo"), /set images = e\.previous/);
});
