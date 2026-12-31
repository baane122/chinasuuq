import type { Listing, SearchResult } from "./marketApi";

const han = /[\u3400-\u9fff\uf900-\ufaff]/u;
// Only public supplier titles are eligible. Reject contact details, links and
// control characters both before translation and before using a reply.
function plainTitle(value: string) {
  if (!value || value.length > 512) return false;
  const text = value.normalize("NFKC");
  return !/[@:/\\?#]|\.[a-z]{2,}|(?:\d[\s()+.-]*){7}|微信|电话|邮箱|联系方式|whatsapp|wechat|\bqq\b|[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/iu.test(text);
}

export function translationSources(titles: string[]) {
  const sources = new Set<string>();
  for (const value of titles) {
    if (typeof value !== "string") continue;
    const title = value.trim();
    if (han.test(title) && plainTitle(title)) sources.add(title);
  }
  return [...sources];
}

type Translator = (texts: string[], target: string) => Promise<Record<string, string>>;
export type EnglishTitles = ReadonlyMap<string, string>;

// Render the first few cards as soon as their batch finishes. translateTexts
// handles byte limits, persistent caching and coalescing in-flight batches.
export async function translateListingTitles(
  sources: string[], translate: Translator, signal: AbortSignal, publish: (names: EnglishTitles) => void,
) {
  const names = new Map<string, string>();
  for (let start = 0; start < sources.length && !signal.aborted;) {
    const batch = sources.slice(start, start + (start === 0 ? 6 : 20));
    start += batch.length;
    const answers = await translate(batch, "en");
    if (signal.aborted) return;
    const before = names.size;
    for (const source of batch) {
      const answer = answers[source];
      if (typeof answer !== "string") continue;
      const name = answer.trim();
      if (/[a-z]/i.test(name) && !han.test(name) && plainTitle(name)) names.set(source, name);
    }
    if (names.size !== before) publish(new Map(names));
  }
}

export function englishListings(result: SearchResult | null, names: EnglishTitles): SearchResult | null {
  if (!result || !names.size) return result;
  const sources = result.sources.map(source => {
    const items = source.items.map(item => {
      const title = names.get(item.title.trim());
      return title ? { ...item, title, originalTitle: item.originalTitle || item.title } : item;
    });
    return { ...source, items };
  });
  return { ...result, sources };
}

// Opening a detail while translations are pending must not replace a newer
// price, MOQ or supplier URL with values from an earlier search response.
export function englishSelection(result: SearchResult | null, selected: Listing | null): Listing | null {
  if (!selected || !han.test(selected.title)) return selected;
  const match = result?.sources.find(s => s.market === selected.market)?.items.find(i => i.id === selected.id);
  return match?.originalTitle === selected.title && !han.test(match.title)
    ? { ...selected, title: match.title, originalTitle: selected.originalTitle || selected.title }
    : selected;
}
