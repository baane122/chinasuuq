import { describe, expect, it } from "vitest";
import { checkoutFreight, estimateLine } from "./checkoutFreight";

describe("Android checkout freight reference", () => {
  it("distinguishes land transport from a new unreviewed checkout build", () => {
    expect(checkoutFreight("land", "5")).toBeNull();
    expect(checkoutFreight("air", "6")).toBeUndefined();
  });

  it("quotes air and sea separately per cart line, with minimum charges", () => {
    const air = checkoutFreight("air", "5")!;
    const sea = checkoutFreight("sea", "5")!;
    expect(estimateLine(air, 0.1)).toBe(15);
    expect(estimateLine(sea, 0.1)).toBe(25);
    expect(estimateLine(air, 12.34)).toBe(104.89);
    expect(estimateLine(sea, 12.34)).toBe(27.15);
    expect([air.days, sea.days]).toEqual(["7–14", "25–35"]);
  });

  it.each([0, -1, Infinity, NaN])("does not invent a quote for %s kg", kg => {
    expect(estimateLine(checkoutFreight("air", "5")!, kg)).toBeNull();
  });
});
