// Device-independent checks for the real pick search, quote URL and save logic.
// Replace Metro's local image requires with asset IDs for Node.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { indexPicks, quoteUrl, savedPickList } from "../src/lib/pickCatalog.ts";

const url = new URL("../src/lib/somaliaPicks.ts", import.meta.url);
const paths = new Set();
const assets = readFileSync(new URL("./pickImages.ts", url), "utf8").replace(/require\(["']([^"']+)["']\)/g, (_, file) => {
  const asset = new URL(file, url);
  assert.ok(existsSync(asset), file);
  paths.add(asset.href);
  return String(paths.size);
});
const entries = JSON.parse(readFileSync(new URL("./picksData.json", url), "utf8"));
const source = readFileSync(url, "utf8")
  .replace('import entries from "./picksData.json";', () => "const entries = " + JSON.stringify(entries) + ";")
  .replace('import { pickImages } from "./pickImages";', () => assets);
const { SOMALIA_PICKS: picks, illustrationFor, listingMedia } = await import("data:text/javascript;base64," +
  Buffer.from(stripTypeScriptTypes(source)).toString("base64"));
assert.ok(picks.length >= 56, "Missing bundled sourcing picks");
const index = indexPicks(picks);
assert.equal(index.byId.size, picks.length, "Duplicate product routes");
assert.ok(index.categories.length >= 13, "Missing categories");
assert.equal(paths.size, picks.length, "Each pick needs individual artwork");
for (const pick of picks) {
  assert.match(pick.id, /^pick-[a-z0-9-]+$/);
  assert.ok(pick.image);
  assert.equal(illustrationFor(pick.title), pick.image);
  for (const phrase of [pick.title, pick.titleSo, pick.category, pick.categorySo]) {
    assert.ok(phrase.trim().length);
    assert.ok(index.search(phrase.toUpperCase(), pick.slug).includes(pick), phrase);
  }
  const otherCategory = index.categories.find(c => c.id !== pick.slug);
  assert.ok(!index.search(pick.title, otherCategory.id).includes(pick));
  const description = pick.title + "\n" + pick.description;
  const quote = new URL(quoteUrl("https://chinasuuq.com", description, 25, pick.id));
  assert.equal(quote.pathname, "/quote/");
  assert.equal(quote.searchParams.get("product"), pick.id);
  assert.equal(quote.searchParams.get("url"), description);
  assert.equal(quote.searchParams.get("qty"), "25");
}
for (const entry of entries) {
  if (entry.alias) assert.equal(illustrationFor(entry.alias), index.byId.get(entry.id).image);
}
assert.equal(illustrationFor("unmapped supplier row"), undefined);
for (const item of picks) {
  const path = "/images/picks/" + item.id.slice(5) + ".webp";
  for (const uri of [path, "https://chinasuuq.com" + path + "?v=2"]) {
    const media = listingMedia({ title_english: "Edited name", images: [uri, "", "https://supplier.invalid/item.jpg"] });
    assert.equal(media.pick.id, item.id);
    assert.deepEqual(media.photos, ["https://supplier.invalid/item.jpg"]);
  }
  assert.equal(listingMedia({ title_english: "  ", title_somali: item.titleSo }).pick?.id, item.id);
  assert.equal(listingMedia({ title_original: item.title }).pick?.id, item.id);
  assert.equal(listingMedia({ images: ["https://supplier.invalid" + path] }).pick, undefined);
}
const { browseWithPicks, buildBrowseCategories } = await import("../src/api/categories.ts");
const first = picks[0];
const table = buildBrowseCategories([{
  id: "db-electronics", slug: first.slug, name_en: first.category, name_so: first.categorySo,
}], []);
const inventory = [{ category_id: table[0].id, title_english: first.title, images: [] }];
const extras = picks.filter(item => listingMedia(inventory[0]).pick?.id !== item.id);
const { categories, groups } = browseWithPicks(table, inventory, extras);
assert.equal(categories.length, index.categories.length);
assert.equal(groups.get(first.slug), table[0].id);
assert.equal(categories.reduce((sum, cat) => sum + cat.count, 0), picks.length);
assert.equal(table[0].count, 0, "UI counts must not change stored inventory counts");
const offline = browseWithPicks([], [], picks);
assert.equal(offline.categories.length, index.categories.length);
for (const c of index.categories) {
  const chip = offline.categories.find(group => group.id === offline.groups.get(c.id));
  assert.equal(chip.count, index.search("", c.id).length);
}
assert.equal(browseWithPicks(table, inventory, []).categories[0].count, 1);
console.log("  ok  inventory, standalone images, saved draft URLs, offline category counts and supplier photo priority");

assert.equal(index.search("  ").length, picks.length);
assert.equal(index.search("zzzz-no-match").length, 0);
assert.equal(new URL(quoteUrl("https://chinasuuq.com", "A & B", NaN)).searchParams.get("qty"), "1");
console.log("  ok  " + picks.length + " bilingual pick routes, images and quotes across " + index.categories.length + " categories");

// The serialized device list must neither leak one account's saved picks to
// the next, nor show a successful save if the underlying write fails.
const [a,b,c] = picks.map(p => p.id);
const data = new Map([["A",JSON.stringify([a,"retired",a])]]);
let blocked = false;
const storage = {
  async getItem(key) { return data.get(key) ?? null; },
  async setItem(key,value) { if (blocked) throw new Error("storage full"); data.set(key,value); },
};
const create = key => savedPickList(storage, key, id => index.byId.has(id));
const account = create("A");
const guest = create("guest");
const hydrated = new Promise(resolve => account.subscribe(resolve));
await hydrated;
assert.deepEqual(account.read(), [a]);
await Promise.all([account.toggle(b), account.toggle(c), account.toggle(a)]);
assert.deepEqual(account.read(), [c,b]);
await guest.toggle(a);
assert.deepEqual(guest.read(), [a]);
blocked = true;
await assert.rejects(account.toggle(b), /storage full/);
assert.deepEqual(account.read(), [c,b]);
blocked = false;
const reopened = create("A");
await new Promise(resolve => reopened.subscribe(resolve));
assert.deepEqual(reopened.read(), [c,b]);
await reopened.toggle(c);
assert.deepEqual(reopened.read(), [b]);
console.log("  ok  saved-pick hydration, pruning, account isolation, concurrent writes and failed write recovery");
