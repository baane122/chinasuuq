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

describe("whole-cart service fees for staff drafts", () => {
  it.each([
    ["149.99", 0], ["150.00", 12], ["275.45", 22.04], ["500.00", 40],
    ["500.01", 30], ["2000.00", 120], ["2000.01", 100], ["2000.10", 100.01],
  ] as const)("computes the automatic fee on %s in goods", (price, expected) => {
    expect(orderAmounts([{ ...item, qty: "1", price }], "999", "").service_fee_usd).toBe(expected);
  });
  it("combines lines before selecting a tier and keeps an explicit zero override", () => {
    const lines = [item, { ...item, qty: "1", price: "499.71" }];
    expect(orderAmounts(lines, "10", "")).toMatchObject({
      subtotal_usd: 500.01, service_fee_usd: 30, total_usd: 540.01, balance_due_usd: 540.01,
    });
    expect(orderAmounts(lines, "10", "0").service_fee_usd).toBe(0);
  });
});
