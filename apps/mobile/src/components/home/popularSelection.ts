import type { Product } from "@/types";

// Preserve the seller/admin gallery order. Never pad a listing with a duplicate
// or with another listing's photography when the supplier only sent one view.
export function productPhotos(product: Product): string[] {
  const unique = new Set<string>();
  for (const value of Array.isArray(product.images) ? product.images : []) {
    if (typeof value === "string" && value.trim()) unique.add(value.trim());
    if (unique.size === 8) break;
  }
  return [...unique];
}

export function selectPopularPicks(products: Product[]): Product[] {
  const seen = new Set<string>();
  const candidates = [];
  for (const product of products) {
    if (!product?.id || seen.has(product.id)) continue;
    const photos = productPhotos(product);
    if (!photos.length) continue;
    seen.add(product.id);
    candidates.push({ product, complete: photos.length >= 3 });
  }
  // Explicit staff placement wins even if a pin has just one real photo.
  // For unpinned items, prefer complete galleries and then marketplace sales.
  return candidates.sort((a, b) => {
    const left = a.product.curation;
    const right = b.product.curation;
    const featured = Number(!!right?.featured) - Number(!!left?.featured);
    if (featured) return featured;
    if (left?.featured && right?.featured) {
      return (left.rank ?? Number.MAX_SAFE_INTEGER) - (right.rank ?? Number.MAX_SAFE_INTEGER);
    }
    return Number(b.complete) - Number(a.complete)
      || (b.product.sales_count || 0) - (a.product.sales_count || 0);
  }).slice(0, 10).map(({ product }) => product);
}
