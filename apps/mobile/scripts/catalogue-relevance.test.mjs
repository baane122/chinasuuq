import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { indexCatalogue, indexPicks } from "../src/lib/pickCatalog.ts";

const picks = JSON.parse(readFileSync(new URL("../src/lib/picksData.json", import.meta.url), "utf8"));
const index = indexPicks(picks);
const ids = (query, group) => index.search(query, group).map(item => item.id);

test("footwear searches never return luggage from the same shelf", () => {
  for (const q of ["shoes", "  SHOE ", "footwear", "kabo", "Kabaha"]) {
    assert.deepEqual(ids(q), ["pick-sneakers", "pick-sandals"], q);
    assert.deepEqual(ids(q, "shoes-bags"), ids(q));
    assert.deepEqual(ids(q, "fashion"), []);
  }
  assert.deepEqual(ids("cross-strap sandals"), ["pick-sandals"]);
  assert.deepEqual(ids("kabo isboorti"), ["pick-sneakers"]);
  assert.deepEqual(ids("kabaha isboortiga"), ["pick-sneakers"]);
  assert.deepEqual(ids("trainers"), ["pick-sneakers"]);
  assert.deepEqual(ids("travel shoes"), []);
});

test("a single item category and the entire shelf remain distinct", () => {
  const shelf = ids("", "shoes-bags");
  for (const q of ["Shoes & Bags", "Shoes and Bags", "Kabaha iyo boorsooyinka", "shoes-bags"]) {
    assert.deepEqual(ids(q), shelf, q);
  }
  for (const q of ["bag", "bags", "boorsooyin", "boorsada", "shandad"]) {
    assert.deepEqual(ids(q, "shoes-bags"), ["pick-handbag", "pick-duffel"]);
  }
  assert.deepEqual(ids("travel bags"), ["pick-duffel"]);
  assert.deepEqual(ids("boorso safar"), ["pick-duffel"]);
  assert.deepEqual(ids("school bag"), ["pick-backpack"]);
  assert.deepEqual(ids("snea"), ["pick-sneakers"]);
  assert.deepEqual(ids("charger"), ["pick-power-bank"]);
  assert.deepEqual(ids("   "), picks.map(p => p.id));
});

test("inventory ranks direct titles ahead of synonyms and keeps explicit sorts stable", () => {
  const items = [
    { title: "Travel bag", market: "1688" },
    { title: "Sandals", market: "alibaba" },
    { title: "Women's running shoes", market: "1688" },
    { title: null, original: "跨境大码男鞋2025跑鞋", market: "1688" },
    { title: "Shoes", market: "alibaba" },
    { title: null, original: "女包", market: "alibaba" },
  ];
  let built = 0;
  const inventory = indexCatalogue(items, p => {
    built++;
    return { titles: [p.title, p.original], categories: ["Shoes & Bags", "Kabo"] };
  });
  const [bag, sandals, running, imported, shoes, handbag] = items;
  assert.deepEqual(inventory.search("shoes"), [shoes, running, sandals, imported]);
  assert.deepEqual(inventory.search("shoes", false), [sandals, running, imported, shoes]);
  assert.deepEqual(inventory.search("kabo").filter(p => p.market === "1688"), [running, imported]);
  assert.deepEqual(inventory.search("boorsooyin"), [bag, handbag]);
  assert.deepEqual(inventory.search("running shoes"), [running]);
  assert.deepEqual(inventory.search("men's shoes"), []);
  assert.deepEqual(inventory.search("跑鞋"), [imported]);
  assert.equal(built, items.length);
  assert.deepEqual(inventory.search(""), items);
});
