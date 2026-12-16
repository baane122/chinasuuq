import { describe, expect, it } from "vitest";
import { shouldShowQuoteAssistant } from "../src/lib/quoteAssistantVisibility";

describe("quote assistant visibility", () => {
  it("is visible on the untouched form", () => {
    expect(shouldShowQuoteAssistant("idle", null)).toBe(true);
  });

  it("hides once items have been extracted", () => {
    expect(shouldShowQuoteAssistant("idle", [{ name: "Pot", quantity: 10 }])).toBe(false);
  });

  it("stays hidden during and after submission", () => {
    expect(shouldShowQuoteAssistant("submitting", null)).toBe(false);
    expect(shouldShowQuoteAssistant("success", null)).toBe(false);
    expect(shouldShowQuoteAssistant("error", null)).toBe(false);
  });
});
