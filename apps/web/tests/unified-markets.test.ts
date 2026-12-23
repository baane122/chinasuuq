import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultLanding, landingSchema } from "../src/lib/landingContent";
import {
  historicMarketName, sourceMarketName, sourcingMarketplaceValue, unifiedMarketIds, unifiedMarkets,
} from "../src/lib/unifiedMarkets";

describe("unified market registry", () => {
  it("offers exactly the four current sources and no retired storefronts", () => {
    expect(unifiedMarketIds).toEqual(["1688", "alibaba", "yiwugo", "chinagoods"]);
    expect(unifiedMarkets.map(market => market.name)).toEqual(["1688", "Alibaba.com", "YiwuGo", "ChinaGoods"]);
    expect(new Set(unifiedMarkets.map(market => market.id)).size).toBe(4);
  });

  it("allows only unified sources to be featured in editable landing content", () => {
    for (const featuredMarket of unifiedMarketIds) {
      expect(landingSchema.safeParse({ ...defaultLanding, featuredMarket }).success).toBe(true);
    }
    for (const featuredMarket of ["taobao", "dollarstore", "unknown"]) {
      expect(landingSchema.safeParse({ ...defaultLanding, featuredMarket }).success).toBe(false);
    }
  });

  it("keeps historic quote links understandable without advertising old storefronts", () => {
    expect(historicMarketName("taobao")).toBe("Taobao / Tmall");
    expect(historicMarketName("dollarstore")).toBe("1$ Dollar Store");
    expect(historicMarketName("alibaba")).toBeUndefined();
    expect(sourceMarketName("alibaba")).toBe("Alibaba.com");
    expect(sourceMarketName("taobao")).toBe("Taobao / Tmall");
    expect(sourceMarketName("toString")).toBeUndefined();
  });

  it("fits every source into the existing unchanged sourcing enum contract", () => {
    expect(sourcingMarketplaceValue("1688")).toBe("1688");
    expect(sourcingMarketplaceValue("yiwugo")).toBe("yiwugo");
    expect(sourcingMarketplaceValue("chinagoods")).toBe("chinagoods");
    expect(sourcingMarketplaceValue("taobao")).toBe("taobao");
    for (const source of ["alibaba", "dollarstore", "unknown", "", null, undefined]) {
      expect(sourcingMarketplaceValue(source)).toBeNull();
    }
  });

  it("redirects old marketplace and catalog URLs instead of resurrecting the storefronts", () => {
    const config = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8"));
    expect(config.redirects).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "/marketplaces/:market", destination: "/quote/?mp=:market" }),
      expect.objectContaining({ source: "/marketplaces", destination: "/#markets" }),
      expect.objectContaining({ source: "/catalog/:path*", destination: "/#markets" }),
      expect.objectContaining({ source: "/products/:path*", destination: "/" }),
      expect.objectContaining({ source: "/admin/marketplaces", destination: "/admin/market-search/" }),
    ]));
  });
});
