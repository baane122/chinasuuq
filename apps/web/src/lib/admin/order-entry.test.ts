import { describe, expect, it } from "vitest";
import { orderAmounts } from "./order-entry";

const item = { key: 0, name: " Cable ", qty: "3", price: "0.10" };
describe("staff order entry", () => {
  it("uses cent totals and emits the line shape read by sync_order_items", () => {
    expect(orderAmounts([item, { ...item, qty: "1", price: "1.01" }], "2", "0.02")).toEqual({
      subtotal_usd: 1.31, shipping_estimate_usd: 2, service_fee_usd: 0.02,
      total_usd: 3.33, balance_due_usd: 3.33,
      items: [{ product_name: "Cable", quantity: 3, unit_price: 0.1 }, { product_name: "Cable", quantity: 1, unit_price: 1.01 }],
    });
  });
  it.each([{ qty: "0" }, { qty: "1.5" }, { name: "   " }, { price: "1.005" }, { price: "-1" }, { price: "Infinity" }])(
    "rejects an invalid row %o", bad => expect(() => orderAmounts([{ ...item, ...bad }], "", "")).toThrow()
  );
  it("rejects empty drafts and invalid costs", () => {
    expect(() => orderAmounts([], "0", "")).toThrow();
    expect(() => orderAmounts([item], "-1", "")).toThrow();
    expect(() => orderAmounts([item], "", "3e5")).toThrow();
  });
});
