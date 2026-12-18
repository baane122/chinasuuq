import type { CatalogProduct, TrendingItem, TrendingRpcRow } from "@/lib/catalog";

// Mirrors apps/mobile/src/api/trending.ts assemble() and Home's catalogue grid.
// Web publish preview fills with best sellers only on an otherwise empty feed.
// Android fills every remaining slot and has its own 200-product cache.
export const MOBILE_SLOTS = 20;
export const MOBILE_ROWS = 200;
export const MOBILE_DAYS = 7;

function stamp(product: CatalogProduct) {
  return Date.parse(product.last_synced_at || "") || Date.parse(product.updated_at || "") ||
    Date.parse(product.created_at || "") || 0;
}

export function mobileHome(products: CatalogProduct[], ranking: TrendingRpcRow[]) {
  const active = products.filter(p => p.status === "active").slice(0, MOBILE_ROWS);
  const byId = new Map(active.map(p => [p.id, p]));
  const pins = active.filter(p => p.curation.featured).sort((a, b) =>
    (a.curation.rank ?? Number.MAX_SAFE_INTEGER) - (b.curation.rank ?? Number.MAX_SAFE_INTEGER) ||
    stamp(b) - stamp(a) || a.title.localeCompare(b.title)
  );
  const browse = [...active].sort((a, b) => (b.sales_count ?? 0) - (a.sales_count ?? 0));
  const cards: TrendingItem[] = [];
  const taken = new Set<string>();
  function add(product: CatalogProduct, source: TrendingItem["source"], row?: TrendingRpcRow) {
    if (cards.length >= MOBILE_SLOTS || taken.has(product.id)) return;
    taken.add(product.id);
    cards.push({
      product, source, eventCount: row?.event_count ?? null,
      rank: product.curation.rank, score: row?.score ?? null,
    });
  }
  for (const p of pins) add(p, "pinned");
  let unresolved = false;
  for (const row of ranking.slice(0, MOBILE_SLOTS)) {
    const p = byId.get(row.product_id);
    // A phone can show a view-only card returned by the RPC without a local
    // product. Never present a draft or grant write controls for an unknown id.
    if (p) add(p, "behaviour", row);
    else if (cards.length < MOBILE_SLOTS) unresolved = true;
  }
  for (const p of browse) {
    if ((p.sales_count ?? 0) > 0) add(p, "bestseller");
  }
  return { cards, browse, pins, unresolved };
}

export function mobilePrice(product: CatalogProduct, cnyPerUsd: number | null) {
  // A yuan price overrides a stale USD estimate, as in mobile/src/db/index.ts.
  if (product.priceCnyMin && product.priceCnyMin > 0) {
    return cnyPerUsd && cnyPerUsd > 0
      ? { usd: product.priceCnyMin / cnyPerUsd }
      : { cny: product.priceCnyMin };
  }
  return product.priceUsd && product.priceUsd > 0 ? { usd: product.priceUsd } : null;
}
