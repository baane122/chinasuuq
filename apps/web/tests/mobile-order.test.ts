import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { customerLabels, mobileStages } from "@/lib/admin/mobileOrder";

describe("Customer tracking preview", () => {
  it("matches the English and Somali stages in the mobile tracker", () => {
    const native = readFileSync(new URL("../../mobile/src/lib/orderProgress.ts", import.meta.url), "utf8");
    const stages = [...native.matchAll(/\["(\w+)", "([^"]+)", "([^"]+)"\]/g)];
    expect(stages).toHaveLength(15);
    for (const [, key, en, so] of stages)
      expect(mobileStages[key]).toEqual([en, so]);
    expect(customerLabels("cancelled").stage).toEqual(["Cancelled", "La joojiyay"]);
  });
  it("never confuses missing or failed payments with a settled payment", () => {
    expect(customerLabels("unknown").paid).toBeNull();
    expect(customerLabels("pending", "failed").paid?.[0]).toBe("Failed");
    expect(customerLabels("pending", "confirmed").paid).toEqual(["Paid", "La bixiyay"]);
    expect(customerLabels("constructor").stage[0]).toBe("Status unavailable");
  });
});
