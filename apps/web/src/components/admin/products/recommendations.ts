import { illustrationFor, SOMALIA_PICKS, type SomaliaPick } from "@/lib/somaliaPicks";
import type { CategoryRow } from "@/lib/catalog";
import type { ProductFormValues } from "@/lib/admin/productWrites";

const fold = (text: string | null) => (text ?? "").normalize("NFKD").toLowerCase()
  .replace(/\p{Mark}/gu, "").replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim();

export function searchPicks(items: SomaliaPick[], group: string, search: string) {
  const words = fold(search).split(" ").filter(Boolean);
  return items.filter((p) => {
    if (group && group !== p.slug) return false;
    if (!words.length) return true;
    const terms = fold([p.category, p.categorySo, p.title, p.titleSo, p.description, p.descriptionSo].join(" "));
    return words.every((word) => terms.includes(word));
  });
}

// Resolve to an existing active category only. Keep a readable category name
// when a store has a different taxonomy, without generating database IDs.
export function pickDraft(item: SomaliaPick, categories: CategoryRow[]): Partial<ProductFormValues> {
  const active = categories.filter((c) => c.is_active !== false);
  const matched = active.find((c) => fold(c.slug) === fold(item.slug)) ??
    active.find((c) => fold(c.name_en) === fold(item.category) || (c.name_so && fold(c.name_so) === fold(item.categorySo)));
  return {
    marketplace: "chinasuuq",
    title_english: item.title,
    title_somali: item.titleSo,
    description_english: item.description,
    description_somali: item.descriptionSo,
    images: [item.image],
    categoryId: matched?.id ?? null,
    categoryText: matched?.name_en || item.category,
    status: "draft",
    stock_status: "out_of_stock",
    is_verified: false,
    acquisition_method: "manual",
  };
}

// The draft editor previews the local asset even in a staging deployment.
// Persist a stable absolute URL for the native app, never a preview hostname.
const pickFolder = /^\/images\/picks\/[a-z0-9_-]+\.webp$/i;
const origin = "https://chinasuuq.com";
export function publishedImage(url: string) {
  return pickFolder.test(url) ? origin + url : url;
}

export function previewImage(url: string) {
  const path = url.slice(origin.length);
  return url.startsWith(origin) && pickFolder.test(path) ? path : url;
}

type Titles = { title_english?: string | null; title_somali?: string | null; title_original?: string | null };

export function referencePhoto(product: Titles) {
  return illustrationFor(product.title_english) ?? illustrationFor(product.title_somali) ??
    illustrationFor(product.title_original);
}

// Keep the original image list intact for saves and imports. The next supplier
// photo takes precedence over a generated illustration if the cover fails.
export function productPhotos(product: Titles & { images: string[]; primaryImage?: string | null }) {
  const candidates = [product.primaryImage, ...product.images, referencePhoto(product)];
  return [...new Set(candidates.flatMap(url => url ? [previewImage(url)] : []))];
}

export function categoryPhotos(category: { image_url: string | null; slug: string | null; name: string }) {
  const example = SOMALIA_PICKS.find(p => p.slug === category.slug) ??
    SOMALIA_PICKS.find(p => [fold(p.category), fold(p.categorySo)].includes(fold(category.name)));
  return [category.image_url, example?.image].flatMap(url => url ? [previewImage(url)] : []);
}
