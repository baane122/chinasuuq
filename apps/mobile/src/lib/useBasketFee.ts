import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { priceBasket, type FeeQuote } from "@/lib/basketPricing";
import type { CartItem } from "@/types";

// A quote contains only the amount and its exact subtotal. Keep a short,
// bounded in-memory cache so navigating to checkout never flashes a zero fee.
const quotes = new Map<number, FeeQuote & { validUntil: number }>();

function fresh(goods: number) {
  const entry = quotes.get(goods);
  return entry && entry.validUntil > Date.now() ? entry : undefined;
}

export function useBasketFee(items: readonly CartItem[], cnyPerUsd: number) {
  const base = useMemo(() => priceBasket(items, cnyPerUsd), [items, cnyPerUsd]);
  const goods = base.kind === "unquoted" ? base.goods : null;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ goods: number; failed: boolean; quote?: FeeQuote }>();
  useEffect(() => {
    if (goods === null) return;
    const saved = fresh(goods);
    if (saved) {
      setResult({ goods, failed: false, quote: saved });
      return;
    }
    setResult({ goods, failed: false });
    let current = true;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const { data, error } = await supabase
          .rpc("quote_mobile_service_fee", {
            p_goods_cents: goods,
          })
          .abortSignal(controller.signal);
        if (!current) return;
        if (error || typeof data !== "number" || !Number.isSafeInteger(data) || data <= 0 || data > goods)
          throw new Error("Fee quote unavailable");
        const quote = { goods, fee: data, validUntil: Date.now() + 120000 };
        if (quotes.size >= 24) quotes.delete(quotes.keys().next().value!);
        quotes.set(goods, quote);
        setResult({ goods, failed: false, quote });
      } catch {
        if (current) setResult({ goods, failed: true });
      } finally {
        clearTimeout(timeout);
      }
    }, 170);
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [goods, attempt]);
  // An earlier response can never price a different basket. The server
  // verifies amounts again on submission, including offline retries.
  const matching = goods !== null && result?.goods === goods ? result : undefined;
  const quote = goods !== null ? (matching?.quote ?? fresh(goods)) : undefined;
  return { quote, failed: !!matching?.failed, retry: () => setAttempt((n) => n + 1) };
}
