import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { SOMALIA_PICKS, illustrationFor } from "../src/lib/somaliaPicks";
import { fetchTrendingFeed, toCatalogProduct, type ProductRow } from "../src/lib/catalog";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../src/lib/supabase", () => ({ supabase: { rpc, from } }));

it("gives every department original bilingual cards with a local WebP", () => {
  expect(new Set(SOMALIA_PICKS.map(p => p.id)).size).toEqual(SOMALIA_PICKS.length);
  expect(new Set(SOMALIA_PICKS.map(p => p.image)).size).toEqual(SOMALIA_PICKS.length);
  const groups = new Set(SOMALIA_PICKS.map(p => p.slug));
  expect(groups.size).toBeGreaterThanOrEqual(13);
  for (const slug of groups) expect(SOMALIA_PICKS.filter(p => p.slug === slug).length).toBeGreaterThanOrEqual(4);
  for (const p of SOMALIA_PICKS) {
    for (const value of Object.values(p)) expect(value.trim()).toBeTruthy();
    expect(p.image).toMatch(/^\/images\/picks\/[a-z0-9-]+\.webp$/);
    const bytes = readFileSync("public" + p.image);
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    expect(bytes.length).toBeLessThan(120_000);
    expect(illustrationFor(p.titleSo)).toBe(p.image);
  }
});

it("shows reference art only as a fallback without replacing the supplier's images", () => {
  const row = { id: "e", title_english: "Wireless Earbuds Pro", images: [] } as unknown as ProductRow;
  const product = toCatalogProduct(row);
  expect(product.primaryImage).toBe("/images/picks/earbuds.webp");
  expect(product.images).toEqual([]);
  const url = "https://supplier.example/image.jpg";
  expect(toCatalogProduct({ ...row, images: [url] }).primaryImage).toBe(url);
  expect(toCatalogProduct({ ...row, title_english: "Wireless adaptor" }).primaryImage).toBeNull();
});

function response(data: object[]) {
  const q = { data, select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis() };
  from.mockReturnValueOnce(q);
  return q;
}

it("applies the shelf limit to pins and filters featured items on the server", async () => {
  rpc.mockResolvedValueOnce({ data: [] });
  const pins = response([3, 1, 2].map(rank => ({ id: String(rank), status: "active", attributes: { _curation: { featured: true, rank } } })));
  const feed = await fetchTrendingFeed({ limit: 2 });
  expect(feed.ok && feed.data.items.map(item => item.product.id)).toEqual(["1", "2"]);
  expect(pins.eq).toHaveBeenCalledWith("attributes->_curation->>featured", "true");
});

it("excludes draft or archived products from the behaviour shelf", async () => {
  rpc.mockResolvedValueOnce({ data: [{ product_id: "draft" }, { product_id: "listed" }] });
  response([]);
  const ranked = response([{ id: "draft", status: "draft" }, { id: "listed", status: "active" }]);
  const feed = await fetchTrendingFeed();
  expect(feed.ok && feed.data.items.map(item => item.product.id)).toEqual(["listed"]);
  expect(ranked.eq).toHaveBeenCalledWith("status", "active");
});
