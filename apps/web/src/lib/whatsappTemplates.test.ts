import { describe, expect, it } from "vitest";
import { defaults, fillMessage, messageIssue, publishedSchema, statusText } from "./whatsappTemplates";

describe("public WhatsApp copy", () => {
  it("accepts the shared bilingual defaults and Unicode up to 600 code points", () => {
    expect(publishedSchema.parse(defaults)).toEqual(defaults);
    expect(messageIssue("support", "📦".repeat(600))).toBe("");
    expect(messageIssue("support", "📦".repeat(601))).toBeTruthy();
    expect(messageIssue("basket", "{items}\n{total}\n{items}")).toBe("");
  });
  it("rejects missing or foreign variables, unsafe controls and malformed templates", () => {
    expect(messageIssue("basket", "{total}")).toBeTruthy();
    expect(messageIssue("product", "{product}{status}")).toBeTruthy();
    expect(messageIssue("order", "{{reference}}")).toBeTruthy();
    for (const text of ["\n ", "{reference}", "help\u0007", "help\u2068", "help\u202e", "help\udc00"]) {
      expect(messageIssue("support", text)).toBeTruthy();
    }
    expect(publishedSchema.safeParse({ ...defaults, order: { en: "{reference}" } }).success).toBe(false);
    expect(publishedSchema.safeParse({ ...defaults, recipient: "other" }).success).toBe(false);
  });
  it("interpolates once and preserves literal replacement syntax in customer content", () => {
    const items = "$& $' $1 {total} {items}";
    expect(fillMessage("{items}\n{total}", { items, total: "$18.00" })).toBe(items + "\n$18.00");
    expect(statusText("in_transit", "en")).toBe("in transit");
    expect(statusText("shipped", "so")).toBe("la diray");
  });
});
