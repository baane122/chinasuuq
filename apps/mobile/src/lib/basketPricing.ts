/** The mobile v2 checkout rounds the USD merchandise subtotal once, then the fee.
 * International shipping and other pass-through charges are never commissionable. */
export const MIN_GOODS_CENTS = 15_000;

export type FeeQuote = { goods: number; fee: number };

const dollarMarkets = new Set([
  "dollarstore",
  "dollar store",
  "1$",
  "1$ dollar store",
  "one dollar",
  "onedollar",
  "huolangjun666.com",
  "huolangjun",
]);

type PricedLine = {
  quantity: number;
  price_usd_estimated: number;
  price_cny_snapshot?: number;
  product?: { marketplace?: string };
};

type Base = { goods: number; units: number[]; amounts: number[]; unitUSD: number[] };
export type Basket =
  | (Base & { kind: "invalid" })
  | (Base & { kind: "short"; missing: number })
  | (Base & { kind: "unquoted" })
  | (Base & { kind: "ready"; fee: number; total: number });

const cents = (usd: number) => Math.round((usd + usd * Number.EPSILON) * 100);

export function priceBasket(lines: readonly PricedLine[], cnyPerUsd: number, quote?: FeeQuote): Basket {
  const invalid: Basket = { kind: "invalid", goods: 0, units: [], amounts: [], unitUSD: [] };
  const units: number[] = [],
    amounts: number[] = [],
    unitUSD: number[] = [];
  let goods = 0,
    yuan = 0,
    dollars = 0;
  for (const line of lines) {
    const { quantity, price_cny_snapshot: cny } = line;
    const market = String(line.product?.marketplace ?? "")
      .trim()
      .toLowerCase();
    if (cny != null && (!Number.isFinite(cny) || cny < 0)) return invalid;
    const convert = cny != null && cny > 0 && !dollarMarkets.has(market);
    if (convert && (!Number.isFinite(cnyPerUsd) || cnyPerUsd <= 0)) return invalid;
    const usd = convert ? cny / cnyPerUsd : line.price_usd_estimated;
    const unit = cents(usd);
    if (
      !Number.isSafeInteger(unit) ||
      unit <= 0 ||
      usd > 100_000 ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 100_000
    )
      return invalid;
    if (convert) yuan += cny * quantity;
    else dollars += usd * quantity;
    // Allocate each row the difference of rounded running totals, so the
    // displayed amounts always add up even when FX yields fractional cents.
    const next = cents(dollars + (yuan ? yuan / cnyPerUsd : 0));
    if (!Number.isSafeInteger(next) || next > Number.MAX_SAFE_INTEGER / 8) return invalid;
    amounts.push(next - goods);
    goods = next;
    units.push(unit);
    unitUSD.push(usd);
  }
  const base = { goods, units, amounts, unitUSD };
  if (goods < MIN_GOODS_CENTS) return { ...base, kind: "short", missing: MIN_GOODS_CENTS - goods };
  if (
    !quote ||
    quote.goods !== goods ||
    !Number.isSafeInteger(quote.fee) ||
    quote.fee <= 0 ||
    quote.fee > goods
  )
    return { ...base, kind: "unquoted" };
  return { ...base, kind: "ready", fee: quote.fee, total: goods + quote.fee };
}

/** Recheck the exact USD summary before accepting a draft or replaying it.
 * The server recalculates the current FX and rejects differences independently. */
export function hasReviewedBasket(order: {
  items: readonly { quantity: number; price_usd: number }[];
  subtotal_usd?: number;
  service_fee_usd?: number;
  total_usd: number;
}): boolean {
  if (!Array.isArray(order.items) || !order.items.length || order.items.some((x) => !x)) return false;
  const priced = priceBasket(
    order.items.map((line) => ({
      quantity: line.quantity,
      price_usd_estimated: line.price_usd,
    })),
    1,
    { goods: cents(order.subtotal_usd ?? NaN), fee: cents(order.service_fee_usd ?? NaN) },
  );
  return (
    priced.kind === "ready" &&
    order.subtotal_usd === priced.goods / 100 &&
    order.service_fee_usd === priced.fee / 100 &&
    order.total_usd === priced.total / 100
  );
}

export const DESTINATIONS = [
  "Hargeisa",
  "Mogadishu",
  "Berbera",
  "Kismayo",
  "Garowe",
  "Bosaso",
  "Mandera",
  "Nairobi",
] as const;
export type FreightMode = "air" | "sea";
export type Destination = (typeof DESTINATIONS)[number];

export function destination(value: unknown): Destination | null {
  return DESTINATIONS.find((city) => city === value) ?? null;
}
