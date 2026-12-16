import { describe, expect, it } from "vitest";
import { detectMarketplace, quoteInput } from "../src/lib/quoteInput";

describe("Product links and share text", () => {
  it("keeps a description and normalizes schemeless marketplace links", () => {
    expect(quoteInput(" 50 travel mugs ")).toEqual({ description: "50 travel mugs", url: "" });
    expect(quoteInput("detail.1688.com/offer/1").url).toBe("https://detail.1688.com/offer/1");
    expect(quoteInput("Blue mugs https://item.taobao.com/x?id=2")).toEqual({ description: "Blue mugs", url: "https://item.taobao.com/x?id=2" });
  });
  it("only classifies marketplace hosts and their subdomains", () => {
    expect(detectMarketplace("https://item.TMALL.COM/product")).toBe("taobao");
    expect(detectMarketplace("https://example.com/?site=1688.com")).toBeNull();
    expect(detectMarketplace("fake1688.com")).toBeNull();
    expect(quoteInput("https://person:pass@example.com").url).toBe("");
  });
});
