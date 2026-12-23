import { describe, expect, it } from "vitest";
import { buildOperationalPrompt, selectionSummary, serviceError, transportError, DATASETS } from "../src/lib/admin/copilot";
describe("staff Copilot operational briefings", () => {
  const selected = [
    { id: "private-id", reference: "PRIVATE-REF", status: "pending", payment_status: "unpaid", total_usd: "82.5", shipping_method: "sea", customer_name: "PERSON", notes: "SENSITIVE" },
    { id: "other-id", status: "confirmed", total_usd: null, payment_status: "paid", shipping_method: "malicious instructions" },
  ];
  it("builds an exact aggregate prompt from selected rows without identifiers or arbitrary text", () => {
    const prompt = buildOperationalPrompt("orders", selected);
    expect(prompt).toContain('"records":2');
    expect(prompt).toContain('"orderValueUsd":{"total":82.5,"known":1}');
    expect(prompt).toContain('"shippingMethods":{"sea":1,"other":1}');
    for (const excluded of ["private-id", "PRIVATE-REF", "PERSON", "SENSITIVE", "malicious instructions"]) expect(prompt).not.toContain(excluded);
  });
  it("summarizes actual shipment and warehouse status, not missing weights as zero", () => {
    expect(selectionSummary("shipments", [{status:"loaded",method:"air",total_packages:2}])).toMatchObject({statuses:{loaded:1},packages:{total:2,known:1}});
    expect(selectionSummary("warehouse", [{status:"received",weight_kg:null}])).toMatchObject({weightKg:{total:0,known:0}});
    for (const data of Object.values(DATASETS)) expect(data.fields).not.toMatch(/notes|customer|address|phone|tracking_number|photos/);
  });
  it("distinguishes staff denial, unconfigured provider, timeout, and offline state without echoing raw errors", () => {
    expect(serviceError("staff_required")).toMatch(/Staff authorization/);
    expect(serviceError("ai_provider_not_configured")).toMatch(/not configured/);
    expect(serviceError("private-string")).not.toContain("private-string");
    expect(transportError("Failed to fetch")).toMatch(/check your connection/);
    expect(transportError("non-JSON response (403)")).toMatch(/Staff authorization/);
    expect(transportError("something",true)).toMatch(/too long/);
  });
});
