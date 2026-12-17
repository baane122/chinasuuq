import { expect, it, vi } from "vitest";
import {
  buildProductPayload, createProduct, EMPTY_PRODUCT_FORM, quickSetStatus, updateProduct,
} from "./productWrites";

const { insert, update, maybeSingle } = vi.hoisted(() => ({
  insert: vi.fn(), update: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock("../supabase", () => ({
  supabase: {
    from: () => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle };
      return { ...chain, insert: insert.mockReturnValue(chain), update: update.mockReturnValue(chain) };
    },
  },
}));

const sample = { id: "chair-1", title_english: "Folding chair", status: "draft" };

it("keeps the visible product specs on an insert and returns the actual single row", async () => {
  const { payload } = buildProductPayload({
    ...EMPTY_PRODUCT_FORM,
    title_english: "Folding chair",
    attributes: [{ key: "Frame", value: "steel" }, { key: "_curation", value: "featured" }],
  }, null, []);
  maybeSingle.mockResolvedValueOnce({ data: sample });
  const result = await createProduct(payload);
  expect(result).toMatchObject({ ok: true, data: { id: "chair-1", title: "Folding chair" } });
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ attributes: { Frame: "steel" } }));
});

it("reads a single updated row and preserves an existing pin while editing specs", async () => {
  const pin = { featured: true, rank: 3 };
  maybeSingle.mockResolvedValueOnce({ data: { attributes: { _curation: pin } } })
    .mockResolvedValueOnce({ data: sample });
  expect(await updateProduct(sample.id, {}, { Frame: "wood" })).toMatchObject({ ok: true, data: sample });
  expect(update).toHaveBeenCalledWith({ attributes: { _curation: pin, Frame: "wood" } });
});

it("returns the exact status-change receipt and refuses missing or mismatched writes", async () => {
  maybeSingle.mockResolvedValueOnce({ data: { id: sample.id } });
  expect(await quickSetStatus(sample.id, "active")).toEqual({ ok: true, data: { id: sample.id } });
  for (const data of [null, {}, { id: "other" }]) {
    maybeSingle.mockResolvedValueOnce({ data });
    expect((await quickSetStatus(sample.id, "draft")).ok).toBe(false);
    maybeSingle.mockResolvedValueOnce({ data });
    expect((await updateProduct(sample.id, {}, null)).ok).toBe(false);
  }
});

it("returns an error for a refused insert instead of a synthetic row", async () => {
  for (const data of [null, {}, []]) {
    maybeSingle.mockResolvedValueOnce({ data });
    expect((await createProduct({})).ok).toBe(false);
  }
  maybeSingle.mockResolvedValueOnce({ error: { message: "Permission denied" } });
  expect(await createProduct({})).toEqual({ ok: false, reason: "Permission denied" });
});
