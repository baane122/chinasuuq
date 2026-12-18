import { describe, expect, it } from "vitest";
import { shipmentOrder } from "./shipmentOrder";

describe("shipment and customer tracking", () => {
  const shipment = { order_id: "one", status: "delivered" } as const;
  const order = { id: "one", order_number: null, reference: "CS001", status: "in_transit" };

  it("shows the actual customer stage in both languages for a possible partial delivery", () => {
    const result = shipmentOrder(shipment, { one: Object.freeze(order) });
    expect(result).toEqual({ reference: "CS001", stage: ["In transit", "Jidka ayuu ku jiraa"], review: true });
    expect(shipmentOrder({ ...shipment, status: "customs" }, { one: order })?.review).toBe(false);
  });

  it.each(["cancelled", "delivered", "unknown", null])("does not flag closed or unknown orders (%s)", status => {
    expect(shipmentOrder(shipment, { one: { ...order, status } })?.review).toBe(false);
  });

  it("distinguishes missing order data from an unlinked shipment", () => {
    expect(shipmentOrder(shipment, {})).toMatchObject({ stage: ["Status unavailable", "Xaalad aan la aqoon"], review: false });
    expect(shipmentOrder({ ...shipment, order_id: null }, {})).toBeNull();
  });
});
