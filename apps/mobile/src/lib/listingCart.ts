// The supplier's dedicated minimum field is the only input here. A number
// in a title, a price break or a sales count is never an order minimum.
import { productImages } from "./product-images.mjs";
import type { Listing, MarketId } from "./marketApi";
import type { CartItem, Locale, Product } from "@/types";

export const MAX_MARKET_QUANTITY = 100_000;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= MAX_MARKET_QUANTITY;
const money = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const units: Record<string, string> = {
  kit: "kits", kits: "kits", packet: "packets", packets: "packets", bundle: "bundles", bundles: "bundles",
  dozen: "dozens", dozens: "dozens", bottle: "bottles", bottles: "bottles", 瓶: "bottles", case: "cases", cases: "cases",
  sheet: "sheets", sheets: "sheets", 张: "sheets", g: "g", gram: "g", grams: "g", 克: "g", tonne: "tons", tonnes: "tons",
  yard: "yards", yards: "yards", 码: "yards", liter: "liters", liters: "liters", litre: "liters", litres: "liters", 升: "liters",
  台: "units", 组: "sets", 对: "pairs", 支: "pcs", m2: "m²", "m²": "m²", "square meters": "m²", "square metres": "m²",
  "square meter": "m²", "square metre": "m²", 平方米: "m²",
  pc: "pcs", pcs: "pcs", piece: "pcs", pieces: "pcs", 件: "pcs", 个: "pcs", 只: "pcs", 条: "pcs",
  unit: "units", units: "units", set: "sets", sets: "sets", 套: "sets", pair: "pairs", pairs: "pairs", 双: "pairs",
  bag: "bags", bags: "bags", 袋: "bags", pack: "packs", packs: "packs", 包: "packs", lot: "lots", lots: "lots",
  box: "boxes", boxes: "boxes", 盒: "boxes", carton: "cartons", cartons: "cartons", 箱: "cartons",
  kg: "kg", kgs: "kg", kilogram: "kg", kilograms: "kg", 千克: "kg", 公斤: "kg", m: "m", meter: "m", meters: "m",
  metre: "m", metres: "m", 米: "m", roll: "rolls", rolls: "rolls", 卷: "rolls", ton: "tons", tons: "tons", 吨: "tons",
};
const unitOf = (value?: string) => {
  const name = typeof value === "string" ? value.trim().toLowerCase() : "";
  return Object.hasOwn(units, name) ? units[name] : "";
};

// Display only. Supplier keys and order options retain the canonical unit.
const somaliUnits: Record<string, string> = {
  units: "xabbo", pcs: "xabbo", pairs: "lammaane", sets: "xirmo", packs: "xirmo", bags: "bac",
  boxes: "sanduuq", cartons: "kartoon", bottles: "dhalo", sheets: "xaashi", rolls: "duub",
  bundles: "xirmo", packets: "baakad", cases: "sanduuq", dozens: "darsin", liters: "litir", tons: "tan",
};
export function displayUnit(unit: string, quantity: number, somali: boolean) {
  if (somali && somaliUnits[unit]) return somaliUnits[unit];
  if (quantity !== 1) return unit;
  return unit === "boxes" ? "box" : unit.replace(/s$/, "");
}

export function listingQuantity(item: Pick<Listing, "minimum" | "minimumUnit" | "orderIncrement">) {
  const value = item.minimum;
  const raw = typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+minimum$/i, "").replace(/^最小起订量/, "起订量") : "";
  const match = raw.length <= 80 && raw.match(/^(?:(?:moq|min(?:imum)?\.?\s*(?:order|purchase)(?:\s*(?:quantity|qty))?|(?:最小)?起[订批购]量?)\s*[:=]?\s*)?(?:≥|>=)?\s*([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)\s*([a-z]+(?: [a-z]+)?|m2|[\u4e00-\u9fff]{1,3}?)?\s*(?:起批|起购|起订|以上|minimum|\(min\.? order\))?$/i);
  const number = typeof value === "number" ? value : match ? Number(match[1].replace(/,/g, "")) : null;
  const suffix = match && match[2] && !/^(?:起批|起购|起订|以上|minimum)$/i.test(match[2]) ? match[2] : "";
  const inline = unitOf(suffix);
  const separate = unitOf(item.minimumUnit);
  const step = item.orderIncrement ?? 1;
  const valid = count(number) && count(step) && !(suffix && !inline) &&
    !(item.minimumUnit && !separate) && !(inline && separate && inline !== separate);
  const minimum = valid ? number : null;
  return { minimum, unit: separate || inline || "units", step: count(step) ? step : 1,
    first: minimum === null ? 1 : Math.ceil(minimum / step) * step };
}

// Only an exact listing ID on the expected marketplace is suitable for an
// order. Drop all referral parameters, fragments and session identifiers.
const paths: Record<MarketId, RegExp> = {
  "1688": /^https:\/\/(?:(?:www|m|detail|detail\.m)\.)?1688\.com\/offer\/(\d+)(?:\.html?)?\/?$/i,
  alibaba: /^https:\/\/(?:(?:www|m|mobile)\.)?alibaba\.com\/product-detail\/(?:[\w%.-]+_)?(\d+)(?:\.html?)?\/?$/i,
  yiwugo: /^https:\/\/(?:(?:www|en|m)\.)?yiwugo\.com\/product\/detail\/(\d+)(?:\.html?)?\/?$/i,
  chinagoods: /^https:\/\/(?:(?:www|en|m|h5)\.)?chinagoods\.com\/product\/(\d+)(?:\.html?)?\/?$/i,
};
export function listingLink(item: Pick<Listing, "market" | "url" | "id">) {
  if (!item.url || item.url.length > 2048 || !/^[1-9]\d{0,31}$/.test(item.id) || !Object.hasOwn(paths, item.market)) return null;
  const bare = item.url.split(/[?#]/)[0];
  if (/%(?:2f|5c|00|0a|0d|2e)/i.test(bare)) return null;
  const id = paths[item.market].exec(bare)?.[1] ?? (item.market === "alibaba"
    ? /^https:\/\/m\.alibaba\.com\/product\/(\d+)(?:\/[\w%.-]+)?\/?$/i.exec(bare)?.[1] : null);
  return id === item.id ? bare : null;
}
// A photo request cannot reprice an order. Keep the visible cover, merge
// genuine new angles and reject any other listing, even on the same market.
export function mergeListingDetail(item: Listing, row: Listing, photosOnly = false): Listing {
  if (!listingLink(item) || !listingLink(row) || item.market !== row.market ||
      item.id !== row.id || item.currency !== row.currency) throw new Error("unverified_result");
  const images = productImages(item.market, {
    image: item.image, images: [...(item.images ?? []), row.image, ...(row.images ?? [])],
  });
  return {
    ...(photosOnly ? item : { ...row, seller: row.seller ?? item.seller }),
    image: images[0] ?? null, images, galleryChecked: true,
  };
}

const titleOf = (s: string) => s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, 180);
const priceTiers = (rows: Listing["priceTiers"]) => {
  if (!Array.isArray(rows) || rows.length > 50) return [];
  const tiers: NonNullable<Listing["priceTiers"]> = [];
  for (const row of rows) {
    if (!row || !count(row.minQty) || !money(row.price) ||
        (row.maxQty !== null && (!Number.isSafeInteger(row.maxQty) || row.maxQty < row.minQty))) return [];
    const last = tiers.at(-1);
    if (last && (last.maxQty === null || last.maxQty >= row.minQty)) return [];
    tiers.push({ minQty: row.minQty, maxQty: row.maxQty, price: row.price });
  }
  return tiers;
};

export const isMarketProduct = (product: Product) =>
  product.attributes?.chinasuuq_origin === "market-search" || product.id?.startsWith("market:") === true;

// Do not forward catalogue entries or customer-created labels for translation.
export function marketCartTitle(product: Product) {
  if (!isMarketProduct(product)) return "";
  const title = product.title_english || product.title_original;
  return typeof title === "string" ? title.trim() : "";
}

export function englishCartItems(items: CartItem[], names: ReadonlyMap<string, string>) {
  if (!names.size) return items;
  return items.map(item => {
    const title = names.get(marketCartTitle(item.product));
    return title ? { ...item, product: { ...item.product, title_english: title } } : item;
  });
}

export function marketQuantity(product: Product) {
  const rule = product.market_order;
  return listingQuantity({ minimum: rule?.minimum ?? null, orderIncrement: rule?.step, minimumUnit: rule?.unit });
}

export function marketUnitPrice(product: Product, qty: number) {
  const rule = product.market_order;
  if (!rule || !count(qty)) return null;
  const tier = priceTiers(rule.tiers).find(t => qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty));
  const amount = tier?.price ?? rule.base;
  return money(amount) ? amount : null;
}

export function marketLineIssue(product: Product, qty: number, locale: Locale): string | null {
  if (!isMarketProduct(product)) return null;
  const so = locale === "so";
  const { minimum, step, unit } = marketQuantity(product);
  if (!listingLink({ id: product.source_product_id, market: product.marketplace as MarketId, url: product.source_url }) ||
      product.id !== "market:" + product.marketplace + ":" + product.source_product_id)
    return so ? "Xiriirka alaabta lama xaqiijin." : "Product link could not be verified.";
  if (minimum === null || product.moq !== minimum) return so ? "Hubi tirada ugu yar ee dalabka." : "Check the supplier minimum.";
  if (!count(qty)) return so ? "Geli tiro dhan oo u dhaxaysa 1 iyo 100,000." : "Enter a whole quantity from 1 to 100,000.";
  if (qty < minimum) return so ? `Ugu yaraan ${minimum} ${displayUnit(unit, minimum, so)}`
    : `Minimum order is ${minimum} ${displayUnit(unit, minimum, so)}.`;
  if (qty % step) return so ? `Ku dalbo tiro ku dhufan ${step}.` : `Order in multiples of ${step}.`;
  if (!marketUnitPrice(product, qty) || !["CNY", "USD"].includes(product.market_order?.currency ?? ""))
    return so ? "Qiimaha alaabta lama xaqiijin." : "Check the unit price.";
  return null;
}

export function listingOptions(product: Product): Record<string, string> {
  return { ID: product.source_product_id, Unit: marketQuantity(product).unit };
}

// A persisted cart can contain a price captured at a different tier. Check
// the original currency so a legitimate change in the FX rate stays valid.
export function marketCartIssue(item: CartItem, locale: Locale): string | null {
  const { product, quantity, price_cny_snapshot, price_usd_estimated } = item;
  if (!isMarketProduct(product)) return null;
  const issue = marketLineIssue(product, quantity, locale);
  if (issue) return issue;
  const price = marketUnitPrice(product, quantity);
  const matches = product.market_order?.currency === "CNY"
    ? price_cny_snapshot === price
    : price_cny_snapshot === 0 && price_usd_estimated === price;
  if (price && matches) return null;
  return locale === "so"
    ? "Qiimaha kaydsan kuma habboona tirada. Dib u xisaabi ama mar kale ku dar alaabta."
    : "The saved price doesn’t match this quantity. Recalculate or add the item again.";
}

// Use a known tier or the top of an advertised range until a tier applies.
// Never treat the cheapest volume discount as the price for every quantity.
export function marketSnapshot(product: Product, qty: number, rate: number): Product | null {
  if (marketLineIssue(product, qty, "en") || !money(rate)) return null;
  const price = marketUnitPrice(product, qty);
  if (!price) return null;
  const cny = product.market_order?.currency === "CNY" ? price : 0;
  const usd = cny ? cny / rate : price;
  if (!money(usd) || Math.round(usd * 100) < 1 || usd > 100_000) return null;
  return { ...product, price_cny_min: cny, price_cny_max: cny, price_usd_estimated: usd };
}

export function listingProduct(item: Listing, fetchedAt?: string | null): Product {
  const { minimum, unit, step } = listingQuantity(item);
  const now = new Date().toISOString();
  const tiers = priceTiers(item.priceTiers);
  const prices = [item.indicativeFrom, item.indicativeTo, ...tiers.map(t => t.price)].filter(money);
  const base = prices.length ? Math.max(...prices) : null;
  const title = titleOf(item.title);
  const images = productImages(item.market, { image: item.image, images: item.images });
  return {
    id: "market:" + item.market + ":" + item.id, marketplace: item.market, source_product_id: item.id,
    source_url: listingLink(item) ?? "", title_original: titleOf(item.originalTitle || item.title), title_english: title, title_somali: "",
    images, category: "", variants: [], stock_status: "unknown",
    attributes: { chinasuuq_origin: "market-search", ...(item.seller ? { supplier: titleOf(item.seller) } : {}) },
    moq: minimum ?? 1, moq_source: minimum ? "regex" : null, moq_confidence: minimum ? 1 : 0,
    moq_raw_text: item.minimum == null ? null : String(item.minimum).slice(0, 80),
    market_order: { minimum, unit, step, currency: item.currency, base, tiers },
    price_cny_min: 0, price_cny_max: 0, price_usd_estimated: 0, domestic_shipping_cny: 0,
    sales_count: 0, supplier_rating: 0, created_at: now,
    last_synced_at: fetchedAt && Number.isFinite(Date.parse(fetchedAt)) ? fetchedAt : now,
  };
}

// The fixed merchant link is supplied by the app. Only the selected supplier
// listing and requested quantity go into the buyer's editable message.
export function listingMessage(item: Listing, qty: number | null, locale: Locale) {
  const so = locale === "so";
  const { unit, minimum, step } = listingQuantity(item);
  const name = { "1688": "1688", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods" }[item.market];
  const quantity = minimum !== null && count(qty) && qty >= minimum && qty % step === 0;
  return [
    so ? "Salaan ChinaSuuq, waxaan rabaa inaan dalbado alaabtan." : "Hello ChinaSuuq, I’d like to buy this product.",
    titleOf(item.title).replace(/(?:https?:\/\/|www\.)\S+/gi, "").slice(0, 100),
    name + " · #" + item.id,
    quantity ? (so ? "Tirada " : "Quantity ") + qty + " " + displayUnit(unit, qty, so)
      : (so ? "Fadlan ii xaqiiji tirada ugu yar." : "Please confirm the minimum order."),
    listingLink(item),
    so ? "Fadlan ii xaqiiji qiimaha, kaydka iyo rarista." : "Please confirm the price, stock and shipping.",
  ].filter(Boolean).join("\n");
}
