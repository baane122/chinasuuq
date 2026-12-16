import { registryFor } from "../config/marketplaceRegistry";

// Identify a product captured in the marketplace browser. Home pages have no listing ID.
export interface DetectedProductLink {
  /** The platform as the marketplace registry spells it when supported; else the raw host family ("pinduoduo", "alibaba"). */
  platform: "1688" | "taobao" | "yiwugo" | "chinagoods" | "dollarstore" | "pinduoduo" | "alibaba";
  /** True when /marketplace/[id] can open this platform in the in-app browser. */
  browsable: boolean;
  /** Marketplace id for router.push({ pathname:"/marketplace/[marketplace]", params:{ marketplace } }) when browsable. */
  marketplaceId: "1688" | "taobao" | "yiwugo" | "chinagoods" | "dollarstore" | null;
  /** The listing id on that platform, when the URL carries one. */
  sourceId: string;
  url: string;
  /** Display name for the chip ("1688", "Taobao", …). */
  label: string;
}

const PLATFORM_LABEL: Record<DetectedProductLink["platform"], string> = {
  "1688": "1688",
  taobao: "Taobao",
  yiwugo: "YiwuGo",
  chinagoods: "ChinaGoods",
  dollarstore: "$1 Store",
  pinduoduo: "Pinduoduo",
  alibaba: "Alibaba",
};

/** Product-id query params each platform uses, in priority order. */
const ID_PARAM_RE = /[?&#](?:offerId|goods_id|goodsId|productId|product_id|id|itemid|item_id|skuId)=([0-9]{5,20})/i;
/** …and the path shapes: /offer/654321098765.html, /product-detail/x/160…, /goods.html?goods_id=. */
const ID_PATH_RES = [
  /\/(?:product\/detail|product-detail|goods\/detail|product|goods|detail)\/([0-9]{5,20})(?:\.html|[/?#]|$)/i,
  /\/offer\/([0-9]{5,20})\.html/i,
  /\/product-detail\/[^/]*?_?([0-9]{9,20})\.html/i,
  /\/a\/([0-9]{9,20})\.html/i,
  /(?:^|[/?&])goods[_-]?id=([0-9]{5,20})/i,
];

/**
 * Extract the first http(s) URL from arbitrary text and classify it. Returns
 * null for anything that is not a product link from a known platform (a bare
 * word, a YouTube link, an order-tracking page).
 */
export function detectProductLink(text: string | null | undefined): DetectedProductLink | null {
  if (!text) return null;
  const match = String(text).match(/https?:\/\/\S+/i);
  if (!match) return null;
  const url = match[0].replace(/[，,。.!！)）\]"']+$/g, "");
  const market = registryFor(url);
  const outside = /^https?:\/\/(?:[\w-]+\.)*(yangkeduo|pinduoduo|alibaba)\.com(?:[/?#]|$)/i.exec(url);
  if (!market && !outside) return null;
  const platform = market?.slug ?? (outside?.[1].toLowerCase() === "alibaba" ? "alibaba" : "pinduoduo");

  // Only a URL that looks like a LISTING, not the site's home/search page.
  // A tracking parameter must not override an explicit listing path.
  let sourceId = "";
  for (const re of ID_PATH_RES) {
    const id = url.split("?")[0].match(re)?.[1];
    if (id) { sourceId = id; break; }
  }
  if (!sourceId) sourceId = url.match(ID_PARAM_RE)?.[1] ?? "";
  if (!sourceId) return null;

  const marketplaceId = market?.slug ?? null;

  return {
    platform,
    browsable: marketplaceId !== null,
    marketplaceId,
    sourceId,
    url,
    label: PLATFORM_LABEL[platform],
  };
}
