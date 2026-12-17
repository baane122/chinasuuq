import { expect, it } from "vitest";
import { SOMALIA_PICKS } from "../../../lib/somaliaPicks";
import type { CategoryRow } from "../../../lib/catalog";
import { categoryPhotos, pickDraft, previewImage, productPhotos, publishedImage, searchPicks } from "./recommendations";

const pick = SOMALIA_PICKS[0];
const cat: CategoryRow = {
  id: "real-category-id", slug: pick.slug, name_en: pick.category, name_so: pick.categorySo,
  icon: null, parent_id: null, sort_order: null, image_url: null, is_active: true,
};

it("finds ideas in either language and intersects a search with the selected category", () => {
  const other = SOMALIA_PICKS.find((p) => p.slug !== pick.slug)!;
  expect(searchPicks(SOMALIA_PICKS, "", pick.titleSo.toUpperCase())).toContain(pick);
  expect(searchPicks(SOMALIA_PICKS, pick.slug, pick.categorySo + " / " + pick.title)).toContain(pick);
  expect(searchPicks(SOMALIA_PICKS, other.slug, pick.title)).not.toContain(pick);
  expect(searchPicks(SOMALIA_PICKS, "", "   ")).toEqual(SOMALIA_PICKS);
});

it("uses an active category or retains the text when a matching category is missing or inactive", () => {
  expect(pickDraft(pick, [cat])).toMatchObject({ categoryId: cat.id, categoryText: cat.name_en });
  expect(pickDraft(pick, [{ ...cat, slug: "old", name_en: null }])).toMatchObject({ categoryId: cat.id });
  expect(pickDraft(pick, [{ ...cat, is_active: false }])).toMatchObject({ categoryId: null, categoryText: pick.category });
});

it("keeps every suggested product private and unverified with no invented sales, prices or quantities", () => {
  expect(SOMALIA_PICKS.length).toBeGreaterThan(0);
  for (const p of SOMALIA_PICKS) {
    const draft = pickDraft(p, []);
    expect(draft).toMatchObject({
      status: "draft", is_verified: false, stock_status: "out_of_stock", title_somali: p.titleSo,
      description_english: p.description, images: [p.image], categoryText: p.category,
    });
    expect([draft.price_cny_min, draft.price_usd_estimated, draft.moq, draft.sales_count]).toEqual(Array(4).fill(undefined));
    expect(publishedImage(p.image)).toBe("https://chinasuuq.com" + p.image);
    expect(previewImage(publishedImage(p.image))).toBe(p.image);
  }
});

it("leaves unrelated and hosted supplier images untouched", () => {
  for (const url of ["/other-photo.webp", "https://supplier.example/images/picks/test.webp", "/images/picks/../x"]) {
    expect(previewImage(url)).toBe(url);
    expect(publishedImage(url)).toBe(url);
  }
});

it("tries each supplier photo once, then the matching illustration, without changing stored links", () => {
  const photos = ["https://merchant.example/cover.webp", "https://merchant.example/backup.webp"];
  const product = { images: [...photos], primaryImage: photos[0], title_english: "  Wireless Earbuds Pro " };
  expect(productPhotos(product)).toEqual([...photos, "/images/picks/earbuds.webp"]);
  expect(product.images).toEqual(photos);
  expect(productPhotos({ images: [publishedImage(pick.image)], primaryImage: pick.image })).toEqual([pick.image]);
});

it("covers matched English, original, and Somali titles while leaving unrelated products empty", () => {
  for (const item of SOMALIA_PICKS) {
    expect(productPhotos({ images: [], title_original: item.title })).toEqual([item.image]);
    expect(productPhotos({ images: [], title_somali: item.titleSo })).toEqual([item.image]);
    expect(productPhotos({ images: [], title_english: item.title })).toEqual([item.image]);
  }
  expect(productPhotos({ images: [], title_english: "Wireless tyre gauge" })).toEqual([]);
});

it("selects exact category artwork only for category cards and honors uploaded covers", () => {
  const original = "https://merchant.example/category.webp";
  expect(categoryPhotos({ image_url: original, slug: pick.slug, name: "" })).toEqual([original, pick.image]);
  expect(categoryPhotos({ image_url: null, slug: null, name: pick.categorySo })).toEqual([pick.image]);
  expect(categoryPhotos({ image_url: null, slug: "unknown", name: "Not listed" })).toEqual([]);
});
