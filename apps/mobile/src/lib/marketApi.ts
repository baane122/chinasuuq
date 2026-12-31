// The public Expo setting is an origin only. Provider keys and credit checks live on the server.
// Public customer marketplace vocabulary. Keep staff browsing / historical
// provenance in a separate catalog; these four are the only search providers.
import { productImages } from "./product-images.mjs";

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
  originalTitle?: string;
  images?: string[];
  galleryChecked?: boolean;
  currency: "USD" | "CNY"; indicativeFrom: number | null; minimum: number | string | null; seller: string | null;
  minimumUnit?: string;
  orderIncrement?: number;
  indicativeTo?: number;
  priceTiers?: { minQty: number; maxQty: number | null; price: number }[];
};
export type SearchResult = {
  kind: "photo" | "link" | "text";
  sources: Array<{ market: MarketId; state: string; items: Listing[]; cached: boolean; fetchedAt?: string | null }>;
};
type Input = { text?: string; market: MarketId | "auto"; photo?: string; consent?: boolean };
const LOOKUP_TIMEOUT = 24_000;
const PHOTO_TIMEOUT = 36_000;
const AVAILABILITY_TIMEOUT = 12_000;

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
function parseResult(data: SearchResult, input: { market: Input["market"]; photo?: string | boolean }): SearchResult {
  const invalid = new Error("invalid_response");
  if (!data || !(input.photo ? data.kind === "photo" : ["text", "link"].includes(data.kind)) ||
      !Array.isArray(data.sources) || !data.sources.length || data.sources.length > 4) throw invalid;
  const seen = new Set<string>();
  for (const src of data.sources) {
    const maxItems = data.kind === "text" && src?.market === "1688" ? 60
      : data.kind === "text" && src?.market === "alibaba" ? 48 : 20;
    if (!src || !isMarket(src.market) || seen.has(src.market) ||
        (input.market !== "auto" && src.market !== input.market) || typeof src.state !== "string" ||
        !Array.isArray(src.items) || src.items.length > maxItems || (src.state !== "results" && src.items.length)) throw invalid;
    seen.add(src.market);
    for (const item of src.items) {
      if (!item || item.market !== src.market || typeof item.id !== "string" || !/^\d{1,32}$/.test(item.id) ||
          typeof item.title !== "string" || !item.title.trim() || !["USD","CNY"].includes(item.currency) ||
          (item.originalTitle != null && (typeof item.originalTitle !== "string" || !item.originalTitle.trim() || item.originalTitle.length > 512)) ||
          (item.indicativeFrom != null && !(Number.isFinite(item.indicativeFrom) && item.indicativeFrom > 0)) ||
          (item.minimumUnit != null && (typeof item.minimumUnit !== "string" || item.minimumUnit.length > 40)) ||
          (item.orderIncrement != null && (!Number.isSafeInteger(item.orderIncrement) || item.orderIncrement <= 0)) ||
          (item.indicativeTo != null && (!Number.isFinite(item.indicativeTo) || item.indicativeTo <= 0)) ||
          (item.priceTiers != null && (!Array.isArray(item.priceTiers) || item.priceTiers.length > 50)) ||
          (item.seller != null && typeof item.seller !== "string") ||
          (item.minimum != null && !["number","string"].includes(typeof item.minimum))) throw invalid;
      // Legacy responses have just a cover. Never pass arbitrary provider
      // fields to the gallery, even if a gateway returns additional metadata.
      const images = productImages(item.market, {
        image: item.image, images: Array.isArray(item.images) ? item.images.slice(0, 12).filter(x => typeof x === "string") : [],
      });
      item.image = images[0] ?? null;
      if (images.length > 1) item.images = images;
      else delete item.images;
      delete item.galleryChecked;
      item.url = safeUrl(item.url, hosts[src.market]);
    }
  }
  return data;
}
export function createMarketClient(value?: string, request: typeof fetch = fetch) {
  const origin = originOf(value);
  let token = "";
  // Check routes without sending the selected photo, its URI or any search terms.
  async function photoMarkets(): Promise<MarketId[]> {
    if (!origin) return [];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AVAILABILITY_TIMEOUT);
    try {
      const options = { credentials: "omit", redirect: "error", signal: controller.signal } as const;
      const client = { "X-ChinaSuuq-Client": "mobile-v1" };
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!token) {
          const res = await request(origin + "/api/mobile/session", {
            ...options, method: "POST", headers: { ...client, "Content-Type": "application/json" }, body: "{}",
          });
          if (!res.ok) return [];
          const session = await res.json();
          if (typeof session?.token !== "string" || !/^[a-f0-9]{48}$/.test(session.token)) return [];
          token = session.token;
        }
        const available = await request(origin + "/api/mobile/photo-markets", {
          ...options, method: "GET", headers: { ...client, Authorization: "Bearer " + token },
        });
        if (available.status === 403) { token = ""; continue; }
        if (!available.ok) return [];
        const data = await available.json();
        return Array.isArray(data?.markets) ? MARKET_IDS.filter(id => data.markets.includes(id)) : [];
      }
      return [];
    } catch { return []; }
    finally { clearTimeout(timeout); }
  }
  async function search(input: Input, signal?: AbortSignal): Promise<SearchResult> {
    if (!origin) throw new Error("not_configured");
    if (input.photo !== undefined && (input.consent !== true || input.photo.length > 1398127 ||
        !input.photo.startsWith("data:image/jpeg;base64,") || input.text !== undefined)) throw new Error("invalid_photo");
    if (signal?.aborted) throw new Error("cancelled");
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, input.photo ? PHOTO_TIMEOUT : LOOKUP_TIMEOUT);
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
        if (reply.status === 403) { token = ""; if (input.photo) throw new Error("expired"); continue; }
        if (!reply.ok) throw new Error(reply.status === 400 ? "invalid_search" : reply.status === 429 ? "wait" : "offline");
        return parseResult(await reply.json(), input);
      }
      throw new Error("expired");
    } catch (error) {
      if (controller.signal.aborted) throw new Error(signal?.aborted ? "cancelled" : "search_timeout");
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
  return { configured: Boolean(origin), photoMarkets, search };
}
const api = createMarketClient(process.env.EXPO_PUBLIC_MARKETPLACE_ORIGIN);
export const apiConfigured = api.configured;
export const searchMarkets = api.search;
export const availablePhotoMarkets = api.photoMarkets;

// Guests and signed-in shoppers share this limited endpoint. Use only the
// public project key, never a personal access token or a supplier credential.
type CustomerEndpoint = { url: string; anonKey: string };
const customerMarkets = ["1688", "alibaba", "chinagoods"] as const;
type CustomerMarket = typeof customerMarkets[number];
type CustomerPayload =
  | { action: "search"; kind: "text" | "link"; market: CustomerMarket; query: string }
  | { action: "photo-markets" }
  | { action: "search-photo"; market: CustomerMarket; photo: string; consent: true };
type CustomerReply = { items?: Listing[]; markets?: string[]; cached?: boolean; fetchedAt?: string | null };

async function postCustomer(payload: CustomerPayload, { url, anonKey }: CustomerEndpoint,
  signal: AbortSignal | undefined, request: typeof fetch): Promise<CustomerReply> {
  if (signal?.aborted) throw new Error("cancelled");
  const origin = originOf(url);
  if (origin !== "https://athkmrvsaijwgsyvwrbp.supabase.co" || !anonKey)
    throw new Error("service_unavailable");
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeout = setTimeout(cancel, payload.action === "photo-markets" ? AVAILABILITY_TIMEOUT
    : payload.action === "search-photo" ? PHOTO_TIMEOUT : LOOKUP_TIMEOUT);
  signal?.addEventListener("abort", cancel);
  try {
    const res = await request(origin + "/functions/v1/marketplace-search", {
      method: "POST", credentials: "omit", redirect: "error", signal: controller.signal,
      headers: { apikey: anonKey, Authorization: "Bearer " + anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403 || res.status === 503) throw new Error("service_unavailable");
    if (res.status === 429) throw new Error("wait");
    if (res.status === 413) throw new Error("invalid_photo");
    if (!res.ok && res.status !== 400) throw new Error("offline");
    const data = await res.json();
    if (data?.error === "invalid_link") throw new Error("invalid_search");
    if (data?.error === "invalid_keyword") throw new Error("invalid_keyword");
    if (data?.error === "busy") throw new Error("busy");
    if (["allowance-stop", "provider_limit", "stopped", "exhausted", "expired", "rate_limited"].includes(data?.error))
      throw new Error("wait");
    if (data?.error === "unverified_result") throw new Error("unverified_result");
    if (["service_unavailable", "provider_unavailable", "permission_denied"].includes(data?.error))
      throw new Error("service_unavailable");
    if (data?.error === "invalid_photo" || data?.error === "photo_too_large") throw new Error("invalid_photo");
    if (!res.ok || data?.error || data?.ok !== true) throw new Error("invalid_response");
    return data;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(signal?.aborted ? "cancelled" : "search_timeout");
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

function customerResult(data: CustomerReply, kind: SearchResult["kind"], market: CustomerMarket): SearchResult {
  const { items, cached = false, fetchedAt } = data;
  if (!Array.isArray(items) || items.length > (kind === "photo" ? 5 : kind === "link" ? 1 : 3) ||
      typeof cached !== "boolean" || (fetchedAt != null &&
        (typeof fetchedAt !== "string" || !Number.isFinite(Date.parse(fetchedAt)))))
    throw new Error("invalid_response");
  return parseResult({ kind, sources: [{ market, items, cached,
    state: items.length ? "results" : "no-match", fetchedAt: fetchedAt ?? (cached ? null : new Date().toISOString()) }] },
    { market, photo: kind === "photo" });
}

export async function searchCustomerMarket(
  input: { text: string; market: MarketId | "auto"; kind: "text" | "link" },
  endpoint: CustomerEndpoint,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<SearchResult> {
  const { kind } = input;
  const query = input.text.trim();
  let market = input.market;
  if (kind === "link") {
    // Only resolve the domain here. The server verifies the product ID and
    // reconstructs the supplier URL without forwarding tracking parameters.
    const host = /^(?:https?:\/\/)?([a-z0-9.-]+)\//i.exec(query)?.[1].toLowerCase();
    if (!host || query.length > 2048) throw new Error("invalid_search");
    if (hosts.alibaba.some(d => host === d || host.endsWith("." + d))) market = "alibaba";
    else if (hosts["1688"].some(d => host === d || host.endsWith("." + d))) market = "1688";
    else throw new Error("invalid_search");
  } else if (kind !== "text" || !query || query.length > 90 || !/^[\p{L}\p{N} ,&'()+-]+$/u.test(query)) {
    throw new Error("invalid_keyword");
  }
  if (market !== "1688" && market !== "alibaba" && market !== "chinagoods")
    throw new Error("choose_market");

  const data = await postCustomer({ action: "search", kind, market, query }, endpoint, signal, request);
  return customerResult(data, kind, market);
}

// This preflight has no photo, local URI, search terms or provider credentials.
export async function availableCustomerPhotoMarkets(
  endpoint: CustomerEndpoint, signal?: AbortSignal, request: typeof fetch = fetch,
): Promise<MarketId[]> {
  const { markets } = await postCustomer({ action: "photo-markets" }, endpoint, signal, request);
  if (!Array.isArray(markets) || !markets.every(m => typeof m === "string")) throw new Error("invalid_response");
  return customerMarkets.filter(m => markets.includes(m));
}

export async function searchCustomerPhoto(
  input: { photo: string; market: MarketId | "auto"; consent: true },
  endpoint: CustomerEndpoint, signal?: AbortSignal, request: typeof fetch = fetch,
): Promise<SearchResult> {
  const { photo, market, consent } = input;
  if (market !== "1688" && market !== "alibaba" && market !== "chinagoods") throw new Error("choose_market");
  if (consent !== true || typeof photo !== "string" || photo.length > 1398127 ||
      !photo.startsWith("data:image/jpeg;base64,/9j/")) throw new Error("invalid_photo");
  const encoded = photo.slice("data:image/jpeg;base64,".length);
  const bytes = encoded.length * 3 / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  if (bytes < 32 || bytes > 1048576 || encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw new Error("invalid_photo");
  const data = await postCustomer({ action: "search-photo", market, photo, consent }, endpoint, signal, request);
  return customerResult(data, "photo", market);
}
