// The only customer-facing marketplace registry on the unified website.
// Legacy marketplace labels are compatibility data, never new storefronts.
export const unifiedMarketIds = ["1688", "alibaba", "yiwugo", "chinagoods"] as const;
export type UnifiedMarketId = (typeof unifiedMarketIds)[number];

const names: Record<UnifiedMarketId, string> = {
  "1688": "1688", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods",
};

export const unifiedMarkets = unifiedMarketIds.map(id => ({ id, name: names[id] }));

const historicalNames = { taobao: "Taobao / Tmall", dollarstore: "1$ Dollar Store" } as const;
type HistoricalMarketId = keyof typeof historicalNames;

export function historicMarketName(id: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(historicalNames, id)
    ? historicalNames[id as HistoricalMarketId] : undefined;
}

/** Old signed clients and stored source links may still pass these IDs. */
export function sourceMarketName(id: string): string | undefined {
  return unifiedMarkets.find(m => m.id === id)?.name ?? historicMarketName(id);
}

/** The production sourcing_requests marketplace enum is unchanged. Non-enum
 * providers are preserved in the request description rather than fabricated. */
export function sourcingMarketplaceValue(id: string | null | undefined): "1688" | "taobao" | "yiwugo" | "chinagoods" | null {
  return id === "1688" || id === "taobao" || id === "yiwugo" || id === "chinagoods" ? id : null;
}
