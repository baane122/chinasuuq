import { describe, expect, it } from "vitest";
import type { CatalogProduct, TrendingRpcRow } from "@/lib/catalog";
import { mobileHome, mobilePrice } from "@/app/admin/(protected)/trending/mobileHome";

function product(id: string, rank: number | null = null, sales = 0, status = "active") {
  return { id, title: id, status, sales_count: sales, curation: { featured: rank !== null, rank } } as CatalogProduct;
}
const ranked = (id: string) => ({ product_id: id, event_count: 9, score: 12 } as TrendingRpcRow);

describe("Mobile Home preview", () => {
  it("fills the active shelf with unique pins, engagement, then marketplace sales", () => {
    const rows = [product("s", null, 13), product("b", null, 30), product("a", 2),
      product("c", 1), product("draft", 1, 100, "draft"), product("d")];
    const { cards, browse } = mobileHome(rows, ["a", "b", "b"].map(ranked));
    expect(cards.map(c => [c.product.id, c.source])).toEqual([
      ["c", "pinned"], ["a", "pinned"], ["b", "behaviour"], ["s", "bestseller"],
    ]);
    expect(browse.map(p => p.id)).toEqual(["b", "s", "a", "c", "d"]);
    expect(cards[2].eventCount).toBe(9);
  });
  it("caps Home at 20, keeps all eligible pins and flags missing ranked rows", () => {
    const preview = mobileHome(Array.from({ length: 21 }, (_, i) => product(String(i), i+1)), [ranked("unknown")]);
    expect(preview.cards).toHaveLength(20);
    expect(preview.pins).toHaveLength(21);
    expect(preview.unresolved).toBe(false);
    expect(mobileHome([], [ranked("unknown")])).toMatchObject({ unresolved: true, cards: [] });
  });
  it("uses current conversion when available and never substitutes a stale USD estimate", () => {
    const p = { ...product("a"), priceUsd: 123, priceCnyMin: 70 };
    expect(mobilePrice(p, 7)).toEqual({ usd: 10 });
    expect(mobilePrice(p, null)).toEqual({ cny: 70 });
    expect(mobilePrice({ ...p, priceCnyMin: null }, 7)).toEqual({ usd: 123 });
    expect(mobilePrice(product("b"), 7)).toBeNull();
  });
});
