import { useEffect, useMemo, useState } from "react";
import { englishLabel } from "./english-title.mjs";
import { translateTexts } from "@/api/translate";
import type { CartItem } from "@/types";
import type { SearchResult } from "./marketApi";
import { englishCartItems, marketCartTitle } from "./listingCart";
import { englishListings, translateListingTitles, translationSources, type EnglishTitles } from "./listingTitles";

export { englishSelection } from "./listingTitles";

function useEnglishTitles(titles: string[]): EnglishTitles {
  // Quantity, price, sort and filter updates may recreate the input objects.
  // Only a change to the actual title list should start a new translation.
  const key = useMemo(() => JSON.stringify(translationSources(titles)), [titles]);
  const [names, setNames] = useState<EnglishTitles>(() => new Map());
  const { local, unknown } = useMemo(() => {
    const local = new Map<string, string>();
    const unknown: string[] = [];
    for (const title of JSON.parse(key) as string[]) {
      const label = englishLabel(title);
      if (label) local.set(title, label);
      else unknown.push(title);
    }
    return { local, unknown };
  }, [key]);
  useEffect(() => {
    if (!unknown.length) return;
    const controller = new AbortController();
    void translateListingTitles(unknown, translateTexts, controller.signal, setNames)
      .catch(() => { /* Keep the supplier name if translation is offline. */ });
    return () => controller.abort();
  }, [unknown]);
  return useMemo(() => new Map([...names, ...local]), [local, names]);
}

export function useEnglishListings(result: SearchResult | null) {
  const titles = useMemo(() => result?.sources.flatMap(source => source.items.map(item => item.title)) ?? [], [result]);
  const names = useEnglishTitles(titles);
  return useMemo(() => englishListings(result, names), [result, names]);
}

// Old builds copied Chinese into both title fields. Project translations for
// the basket, checkout and WhatsApp without mutating an account's saved cart.
export function useEnglishCartItems(items: CartItem[]) {
  const titles = useMemo(() => items.map(({ product }) => marketCartTitle(product)), [items]);
  const names = useEnglishTitles(titles);
  return useMemo(() => englishCartItems(items, names), [items, names]);
}

// Keep extra model and material details on the product page. The request is
// made only when a shopper opens a listing with a compact, local English label.
export function useFullSupplierTitle(original?: string) {
  const [translated, setTranslated] = useState<EnglishTitles>(() => new Map());
  useEffect(() => {
    if (!original || !englishLabel(original)) return;
    const sources = translationSources([original]);
    if (!sources.length) return;
    const controller = new AbortController();
    void translateListingTitles(sources, translateTexts, controller.signal, setTranslated).catch(() => {});
    return () => controller.abort();
  }, [original]);
  return original ? translated.get(original.trim()) : undefined;
}
