// The public Expo setting is an origin only. Provider keys and credit checks live on the server.
// Public customer marketplace vocabulary. Keep staff browsing / historical
// provenance in a separate catalog; these four are the only search providers.
export const MARKET_IDS = ["1688", "alibaba", "yiwugo", "chinagoods"] as const;
export type MarketId = typeof MARKET_IDS[number];
export const MARKET_NAMES: Record<MarketId,string> = {
  "1688": "1688", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods",
};
export function isMarket(value?: string): value is MarketId {
  return MARKET_IDS.some(id => id === value);
}
// Historical order/catalog labels are not discoverable providers.
export function marketplaceLabel(value: string): string {
  if (isMarket(value)) return MARKET_NAMES[value];
  switch (value) {
    case "taobao": return "Taobao";
    case "dollarstore": return "$1 Store";
    case "chinasuuq": return "ChinaSuuq";
    default: return value;
  }
}
export type Listing = {
  market: MarketId; id: string; title: string; url: string | null; image: string | null;
  currency: "USD" | "CNY"; indicativeFrom: number | null; minimum: number | string | null; seller: string | null;
};
export type SearchResult = {
  kind: "photo" | "link" | "text";
  sources: Array<{ market: MarketId; state: string; items: Listing[]; cached: boolean; fetchedAt?: string | null }>;
};
type Input = { text?: string; market: MarketId | "auto"; photo?: string; consent?: boolean };

function originOf(value?: string) {
  if (!value || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value)) return "";
  try { return new URL(value).origin; } catch { return ""; }
}
function safeUrl(value: unknown, domains: string[]) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && !u.username && !u.password && !u.port &&
        domains.some(d => u.hostname === d || u.hostname.endsWith("." + d))) return u.href;
  } catch { /* omit unusable URLs */ }
  return null;
}
const hosts = { "1688": ["1688.com"], alibaba: ["alibaba.com"], yiwugo: ["yiwugo.com", "yiwugou.com"], chinagoods: ["chinagoods.com"] };
function parseResult(data: SearchResult, input: Input): SearchResult {
  const invalid = new Error("invalid_response");
  if (!data || !(input.photo ? data.kind === "photo" : ["text", "link"].includes(data.kind)) ||
      !Array.isArray(data.sources) || !data.sources.length || data.sources.length > 4) throw invalid;
  const seen = new Set<string>();
  for (const src of data.sources) {
    if (!src || !isMarket(src.market) || seen.has(src.market) ||
        (input.market !== "auto" && src.market !== input.market) || typeof src.state !== "string" ||
        !Array.isArray(src.items) || src.items.length > 20 || (src.state !== "results" && src.items.length)) throw invalid;
    seen.add(src.market);
    for (const item of src.items) {
      if (!item || item.market !== src.market || typeof item.id !== "string" || !/^\d{1,32}$/.test(item.id) ||
          typeof item.title !== "string" || !item.title.trim() || !["USD","CNY"].includes(item.currency) ||
          (item.indicativeFrom != null && !(Number.isFinite(item.indicativeFrom) && item.indicativeFrom > 0)) ||
          (item.seller != null && typeof item.seller !== "string") ||
          (item.minimum != null && !["number","string"].includes(typeof item.minimum))) throw invalid;
      item.image = safeUrl(item.image, ["alicdn.com", "yiwugo.com", "yiwugou.com", "chinagoods.com"]);
      item.url = safeUrl(item.url, hosts[src.market]);
    }
  }
  return data;
}
export function createMarketClient(value?: string, request: typeof fetch = fetch) {
  const origin = originOf(value);
  let token = "";
  async function search(input: Input, signal?: AbortSignal): Promise<SearchResult> {
    if (!origin) throw new Error("not_configured");
    if (input.photo !== undefined && (input.consent !== true || input.photo.length > 1398127 ||
        !input.photo.startsWith("data:image/jpeg;base64,") || input.text !== undefined)) throw new Error("invalid_photo");
    if (signal?.aborted) throw new Error("cancelled");
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 95000);
    signal?.addEventListener("abort", cancel);
    const post = (path: string, payload: object, key?: string) => request(origin + path, {
      method: "POST", credentials: "omit", redirect: "error", signal: controller.signal,
      headers: { "Content-Type": "application/json", "X-ChinaSuuq-Client": "mobile-v1",
        ...(key ? { Authorization: "Bearer " + key } : {}) }, body: JSON.stringify(payload),
    });
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!token) {
          const session = await post("/api/mobile/session", {});
          if (!session.ok) throw new Error(session.status === 429 ? "wait" : "offline");
          const guest = await session.json();
          if (typeof guest?.token !== "string" || !/^[a-f0-9]{48}$/.test(guest.token)) throw new Error("invalid_session");
          token = guest.token;
        }
        const reply = await post("/api/marketplace/search", input, token);
        if (reply.status === 403) { token = ""; continue; }
        if (!reply.ok) throw new Error(reply.status === 400 ? "invalid_search" : reply.status === 429 ? "wait" : "offline");
        return parseResult(await reply.json(), input);
      }
      throw new Error("expired");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
  return { configured: Boolean(origin), search };
}
const api = createMarketClient(process.env.EXPO_PUBLIC_MARKETPLACE_ORIGIN);
export const apiConfigured = api.configured;
export const searchMarkets = api.search;
