import type { MarketId, SearchResult } from "./marketApi";

// A request owns its complete lifetime, including session lookup and reading
// the response body. Some native fetch implementations do not settle on abort.
export async function runWithSearchDeadline<T>(
  controller: AbortController, work: () => Promise<T>, ms = 24_000,
): Promise<T> {
  if (controller.signal.aborted) throw new Error("cancelled");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  const stop = new Promise<never>((_, reject) => {
    abort = () => reject(new Error("cancelled"));
    controller.signal.addEventListener("abort", abort);
    timer = setTimeout(() => {
      reject(new Error("search_timeout"));
      controller.abort();
    }, ms);
  });
  try { return await Promise.race([work(), stop]); }
  finally {
    clearTimeout(timer);
    controller.signal.removeEventListener("abort", abort);
  }
}

export type KeywordMatches = Partial<Record<MarketId, SearchResult["sources"][number]>>;

// Switching tabs never starts a paid
// request. All combines just the markets the user already searched.
export function keywordResults(matches: KeywordMatches, market: MarketId | "auto"): SearchResult | null {
  const sources = Object.values(matches).filter(s => market === "auto" || s.market === market);
  return sources.length ? { kind: "text", sources } : null;
}

// Only completed text searches live in memory. Each market expires independently.
// Never persist personal queries, links, empty responses or photo results.
const termKey = (text: string) => text.trim().toLowerCase().replace(/ +/g, " ");
const lifetime = 15 * 60_000;
const supplierLifetime = 4 * 60 * 60_000;
type Entry = { source: SearchResult["sources"][number]; expires: number };

export function createSearchMemory(now = Date.now) {
  const terms = new Map<string, Map<MarketId, Entry>>();
  return {
    read(text: string, market: MarketId | "auto") {
      const entries = terms.get(termKey(text));
      if (!entries) return null;
      const time = now();
      const valid: KeywordMatches = {};
      for (const [id, entry] of entries) {
        if (time < entry.expires && time >= entry.expires - lifetime) valid[id] = entry.source;
      }
      return keywordResults(valid, market);
    },
    save(text: string, result: SearchResult) {
      const key = termKey(text);
      if (!key || key.length > 160 || result.kind !== "text" || /[:/@]/.test(key)) return;
      const time = now();
      const entries = terms.get(key) ?? new Map<MarketId, Entry>();
      for (const source of result.sources) {
        entries.delete(source.market);
        if (source.state !== "results" || !source.items.length) continue;
        const issued = source.fetchedAt ? Date.parse(source.fetchedAt) : source.cached ? NaN : time;
        const expires = Math.min(time + lifetime, issued + supplierLifetime);
        if (expires > time && issued <= time + 60_000) {
          entries.set(source.market, { source: { ...source, cached: true }, expires });
        }
      }
      terms.delete(key);
      if (entries.size) terms.set(key, entries);
      if (terms.size > 24) terms.delete(terms.keys().next().value!);
    },
    update(text: string, source: SearchResult["sources"][number]) {
      // Checking a single listing must not extend the age of its neighbours.
      const entry = terms.get(termKey(text))?.get(source.market);
      if (entry && source.fetchedAt === entry.source.fetchedAt) entry.source = { ...source, cached: true };
    },
  };
}
