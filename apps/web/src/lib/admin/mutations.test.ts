import { expect, it, vi } from "vitest";
import { mutate, updateOrderBatch } from "./mutations";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../supabase", () => ({ supabase: { rpc } }));

it("accepts only a matching mutation receipt and surfaces access errors", async () => {
  const change = { op: "delete", id: "test" } as const;
  const receipt = { ok: true, entity: "shipments", id: "test", op: "delete", before: { id: "test" } };
  rpc.mockResolvedValueOnce({ data: receipt });
  await expect(mutate("shipments", change)).resolves.toEqual({ id: "test" });
  for (const patch of [{ op: "insert" }, { id: "other" }, { entity: "orders" }, { before: null }, { ok: false }]) {
    rpc.mockResolvedValueOnce({ data: { ...receipt, ...patch } });
    await expect(mutate("shipments", change)).rejects.toThrow(/confirm/);
  }
  rpc.mockResolvedValueOnce({ error: { message: "Permission denied" } });
  await expect(mutate("shipments", change)).rejects.toThrow("Permission denied");
});
it("reports the affected count instead of the requested count", async () => {
  rpc.mockResolvedValueOnce({ data: { ok: true, entity: "orders", affected: 1 } });
  expect(await updateOrderBatch(["a", "a", "b"], "inspection")).toBe(1);
  expect(rpc).toHaveBeenLastCalledWith("admin_bulk_update", expect.objectContaining({
    p_ids: ["a", "b"], p_patch: { status: "inspection" },
  }));
  rpc.mockResolvedValueOnce({ data: { ok: true, entity: "orders", affected: 10 } });
  await expect(updateOrderBatch(["a"], "customs")).rejects.toThrow();
  await expect(updateOrderBatch([], "customs")).rejects.toThrow();
  await expect(updateOrderBatch(Array.from({ length: 501 }, (_, i) => String(i)), "customs")).rejects.toThrow();
});
