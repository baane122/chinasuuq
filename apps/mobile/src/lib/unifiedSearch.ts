import type { MarketId, SearchResult } from "./marketApi";

// A request owns its complete lifetime, including session lookup and reading
// the response body. Some native fetch implementations do not settle on abort.
export async function runWithSearchDeadline<T>(
  controller: AbortController, work: () => Promise<T>, ms = 105_000,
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

// Keep results for the active term only. Switching tabs never starts a paid
// request. All combines just the markets the user already searched.
export function keywordResults(matches: KeywordMatches, market: MarketId | "auto"): SearchResult | null {
  const sources = Object.values(matches).filter(s => market === "auto" || s.market === market);
  return sources.length ? { kind: "text", sources } : null;
}
