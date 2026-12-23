/** Mobile checkout preview. USD merchandise only, rounded per unit to match the
 * order RPC. Freight, local delivery, inspections and duties are separate. */
export const MIN_GOODS_CENTS = 15_000;
export const BULK_QUOTE_CENTS = 200_000;

const dollarMarkets = new Set([
  "dollarstore", "dollar store", "1$", "1$ dollar store",
  "one dollar", "onedollar", "huolangjun666.com", "huolangjun",
]);

type PricedLine = {
  quantity: number;
  price_usd_estimated: number;
  price_cny_snapshot?: number;
  product?: { marketplace?: string };
};

type Base = { goods: number; units: number[] };
export type Basket =
  | (Base & { kind: "invalid" })
  | (Base & { kind: "quote" })
  | (Base & { kind: "short"; missing: number })
  | (Base & { kind: "ready"; percent: number; fee: number; total: number });

export function priceBasket(lines: readonly PricedLine[], cnyPerUsd: number): Basket {
  const invalid: Basket = { kind: "invalid", goods: 0, units: [] };
  const units: number[] = [];
  let goods = 0;
  for (const line of lines) {
    const { quantity, price_cny_snapshot: cny } = line;
    const market = String(line.product?.marketplace ?? "").trim().toLowerCase();
    if (cny != null && (!Number.isFinite(cny) || cny < 0)) return invalid;
    let usd = line.price_usd_estimated;
    if (cny != null && cny > 0 && !dollarMarkets.has(market)) {
      if (!Number.isFinite(cnyPerUsd) || cnyPerUsd <= 0) return invalid;
      usd = cny / cnyPerUsd;
    }
    // Absorb sub-ulp error at a half cent, e.g. 1.005 * 100.
    const cents = Math.round((usd + usd * Number.EPSILON) * 100);
    if (!Number.isFinite(usd) || !Number.isSafeInteger(cents) || cents <= 0 || cents > 10_000_000 ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) {
      return invalid;
    }
    goods += cents * quantity;
    if (!Number.isSafeInteger(goods)) return invalid;
    units.push(cents);
  }
  if (goods < MIN_GOODS_CENTS) return { kind: "short", goods, units, missing: MIN_GOODS_CENTS - goods };
  if (goods >= BULK_QUOTE_CENTS) return { kind: "quote", goods, units };
  const percent = goods <= 50_000 ? 8 : 6;
  const fee = Math.floor((goods * percent + 50) / 100);
  return { kind: "ready", goods, units, percent, fee, total: goods + fee };
}

/** Preserve the current server-configured fee while the reviewed order RPC
 * is unavailable. This is an estimate only. Both checkout and basket share it. */
export function priceCurrentBasket(lines: readonly PricedLine[], feeRate: number): Basket {
  const invalid: Basket = { kind: "invalid", goods: 0, units: [] };
  if (!Number.isFinite(feeRate) || feeRate < 0 || feeRate > .5 || !lines.length) return invalid;
  let subtotal = 0;
  const units: number[] = [];
  for (const line of lines) {
    const usd = line.price_usd_estimated;
    if (!Number.isFinite(usd) || usd <= 0 || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 100000) return invalid;
    subtotal += usd * line.quantity;
    units.push(Math.round(usd * 100));
  }
  const goods = Math.round(subtotal * 100);
  const fee = Math.round(subtotal * feeRate * 100);
  if (!Number.isSafeInteger(goods + fee) || !goods) return invalid;
  if (goods < MIN_GOODS_CENTS) return { kind: "short", goods, units, missing: MIN_GOODS_CENTS - goods };
  return { kind: "ready", goods, units, fee, percent: Number((feeRate * 100).toFixed(2)), total: goods + fee };
}

// Unified Market 1.0.0 uses the existing fee policy and signed-in mobile order endpoint.
export const reviewedCheckout = false;

/** Recheck the exact USD summary before accepting a draft or replaying it.
 * The server recalculates the current FX and rejects differences independently. */
export function hasReviewedBasket(order: {
  items: readonly { quantity: number; price_usd: number }[];
  subtotal_usd?: number;
  service_fee_usd?: number;
  total_usd: number;
}): boolean {
  if (!Array.isArray(order.items) || !order.items.length || order.items.some(x => !x)) return false;
  const priced = priceBasket(order.items.map(line => ({
    quantity: line.quantity, price_usd_estimated: line.price_usd,
  })), 1);
  return priced.kind === "ready" &&
    order.subtotal_usd === priced.goods / 100 &&
    order.service_fee_usd === priced.fee / 100 &&
    order.total_usd === priced.total / 100;
}

export const DESTINATIONS = [
  "Hargeisa", "Mogadishu", "Berbera", "Kismayo", "Garowe", "Bosaso", "Mandera", "Nairobi", "Djibouti City",
] as const;
export type FreightMode = "air" | "sea";
export type Destination = (typeof DESTINATIONS)[number];

export function destination(value: unknown): Destination | null {
  return DESTINATIONS.find(city => city === value) ?? null;
}

// Preview air lanes in USD cents/kg. These estimates never enter the order RPC.
const AIR: Partial<Record<Destination, number>> = {
  Hargeisa: 1350, Mogadishu: 1200, Nairobi: 1100, "Djibouti City": 1500,
};

type ShippingLine = {
  quantity: number;
  estimated_kg?: number;
  product: {
    id: string;
    title_english: string;
    category: string;
    attributes?: Record<string, string>;
  };
};

function gramsPerUnit(line: ShippingLine): number | null {
  const p = line.product;
  if (/construction|machinery|power[ -]?bank|perfume|serum/i.test([p.id, p.category, p.title_english].join(" "))) return null;
  const weight = line.estimated_kg ?? p.attributes?.weight;
  const match = String(weight ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*(kg|g|公斤|千克|克)?$/i);
  if (!match) return null;
  const grams = Math.ceil(Number(match[1]) * (/^(g|克)$/i.test(match[2]) ? 1 : 1000));
  return Number.isSafeInteger(grams) && grams > 0 ? grams : null;
}

export function estimateFreight(lines: readonly ShippingLine[], city: string, mode: FreightMode): number | null {
  const lane = destination(city);
  const rate = lane && AIR[lane];
  if (!lines.length || mode !== "air" || !rate) return null;
  let grams = 0;
  for (const line of lines) {
    const unit = gramsPerUnit(line);
    if (!unit || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 100_000) return null;
    grams += unit * line.quantity;
    if (!Number.isSafeInteger(grams)) return null;
  }
  const cents = Math.round(rate * Math.max(1, Math.ceil(grams / 500) / 2));
  return Number.isSafeInteger(cents) && cents < Number.MAX_SAFE_INTEGER - BULK_QUOTE_CENTS * 2 ? cents : null;
}
