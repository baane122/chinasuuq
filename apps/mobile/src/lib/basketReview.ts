import type { CartItem, Locale } from "@/types";
import { listingMedia } from "@/lib/somaliaPicks";
import { getShippingEstimates, knownWeightKg } from "@/lib/shipping";
import { formatUSD, WHATSAPP_NUMBER } from "@/lib/utils";
import {
  priceBasket, type Destination, type FreightMode, type Basket,
} from "@/lib/basketPricing";

export const PAYMENT_METHODS = [
  { id: "zaad", label: "ZAAD", mark: "Z", color: "#168055", supported: true },
  { id: "edahab", label: "eDahab", mark: "e", color: "#A66508", supported: true },
  { id: "evc", label: "EVC Plus", mark: "E", color: "#16734D", supported: true },
  { id: "sahal", label: "SAHAL", mark: "S", color: "#225F99", supported: false },
  { id: "waafi", label: "Waafi", mark: "W", color: "#167968", supported: false },
  { id: "premier", label: "Premier Wallet", mark: "P", color: "#8B435E", supported: false },
  { id: "card", label: "Visa / Mastercard", mark: "V", color: "#264580", supported: false },
  { id: "bank", label: "Bank transfer", mark: "B", color: "#535F72", supported: true },
  { id: "whatsapp", label: "WhatsApp", mark: "W", color: "#197043", supported: true },
] as const;

export function paymentLabel(id: string, so: boolean) {
  const method = PAYMENT_METHODS.find(item => item.id === id);
  return method?.id === "bank" && so ? "Xawaalad bangi" : method?.label;
}

const usd = (cents: number) => formatUSD(cents / 100);
const clean = (value: unknown, limit = 140) => Array.from(String(value ?? "")
  .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/gu, " ")
  .replace(/\s+/g, " ").trim()).slice(0, limit).join("");

export function basketNotice(basket: Basket, so: boolean): string {
  if (basket.kind === "short") {
    return so ? `Ku dar ${usd(basket.missing)} si alaabtu u gaarto $150.`
      : `Add ${usd(basket.missing)} in goods to reach the $150 minimum.`;
  }
  if (basket.kind === "invalid") {
    return so ? "Qiimaha alaabta waa in la hubiyaa. Codso qiime."
      : "Please request a price check. Some items have no reliable price.";
  }
  return so ? "Khidmadda waxaa lagu xisaabiyaa alaabta oo keliya. Rarista waxaa la bixiyaa marka alaabtu timaaddo."
    : "The fee applies to goods only. Freight is paid on arrival.";
}

export function releaseShipping(items: readonly CartItem[]) {
  let air = 0;
  let sea = 0;
  for (const item of items) {
    const weight = item.estimated_kg && item.estimated_kg > 0
      ? item.estimated_kg : knownWeightKg(item.product.attributes ?? {});
    if (!weight || !Number.isFinite(weight)) return { air: null, sea: null };
    const [airEst, seaEst] = getShippingEstimates(
      { weight_kg: weight * item.quantity, domestic_shipping_cny: 0, marketplace: item.product.marketplace }, 1,
    );
    air += airEst.costUSD;
    sea += seaEst.costUSD;
  }
  const quote = (cost: number) => Number.isFinite(cost) ? Math.round(cost * 100) / 100 : null;
  return { air: quote(air), sea: quote(sea) };
}

export function reviewBasket(items: readonly CartItem[], rate: number, city: Destination, mode: FreightMode, locale: Locale, feeQuote?: import("./basketPricing").FeeQuote) {
  const so = locale === "so";
  const l = (en: string, somali: string) => so ? somali : en;
  const basket = priceBasket(items, rate, feeQuote);
  const current = releaseShipping(items)[mode];
  const freight = current === null ? null : Math.round(current * 100);
  const invalidQuantity = items.some(it => !Number.isSafeInteger(it.quantity) || it.quantity < 1 || it.quantity > 100_000);
  const quote = basket.kind !== "ready" || freight === null;
  const unknown = l("By quote", "Qiime sug");
  const method = mode === "air" ? l("Air", "Diyaarad") : l("Sea", "Bad");
  const lines = items.map((item, i) => {
    const p = item.product;
    const title = clean((so && p.title_somali) || p.title_english || p.title_original || p.source_product_id)
      || l("Product", "Alaab");
    const options = Object.entries(item.selected_options ?? {}).map(([k,v]) => clean(k) + " · " + clean(v));
    const variant = clean(options.join(", ") || item.variant?.name, 100);
    const marketplace = clean(p.marketplace, 30);
    const names: Record<string, string> = { "1688": "1688", taobao: "Taobao", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods" };
    const source = Object.hasOwn(names, marketplace) ? names[marketplace] : marketplace;
    const priced = basket.kind === "invalid" ? priceBasket([item], rate) : basket;
    const idx = basket.kind === "invalid" ? 0 : i;
    const unit = priced.units[idx];
    const quantity = Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100_000 ? item.quantity : 0;
    // Match the cart: use supplier images first, followed by a known local
    // listing illustration. Never hand local file paths to a message link.
    const { photos, pick } = listingMedia(p);
    const imageOptions: Array<string | number> = photos.filter(uri => {
      try {
        const url = new URL(uri);
        return url.protocol === "https:" && !url.username && !url.password && !url.port && uri.length <= 2048;
      } catch { return false; }
    }).slice(0, 3);
    if (pick) imageOptions.push(pick.image);
    const image = imageOptions[0] ?? "";
    return {
      id: item.id, title, variant, source, image, imageOptions, quantity,
      each: unit && quantity ? usd(unit) : unknown,
      approximate: unit != null && unit * quantity !== priced.amounts[idx],
      amount: unit && quantity ? usd(priced.amounts[idx]) : unknown,
    };
  });
  const rows = [
    [l("Goods", "Alaabta"), basket.kind === "invalid" ? unknown : usd(basket.goods)],
    [l("Service fee", "Khidmadda"), basket.kind === "ready" ? usd(basket.fee) : unknown],
    [l("Est. freight", "Qiyaasta rarista"), freight === null ? unknown : usd(freight)],
    [l("Est. total", "Wadarta qiyaasta"), basket.kind === "ready" && freight !== null ? usd(basket.total + freight) : unknown],
  ];
  return {
    basket, city, mode, method, freight, lines, rows, quote, so, invalidQuantity,
    // A mixed basket may contain cartons, pairs and kilograms. Count lines
    // in the summary and retain the actual supplier unit beside each item.
    supplierUnits: items.some(item => !!item.product.market_order),
    pieces: lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotalWithFee: basket.kind === "ready" ? usd(basket.total) : "",
    payment: "",
    title: items.some(item => !!item.product.market_order) && basket.kind === "ready"
      ? l("Order request", "Codsi dalab") : quote ? l("Quote request","Codsi qiime") : l("Basket estimate","Qiyaasta dalabka"),
    note: l("Unpaid draft. Please confirm stock, prices and freight.", "Dalab aan la bixin. Fadlan hubi kaydka, qiimaha iyo rarista."),
    notice: basketNotice(basket, so),
  };
}

export type BasketReview = ReturnType<typeof reviewBasket>;

// Include only allowlisted payment names, never recipient details or account numbers.
export function requestPayment(review: BasketReview, methodId: string): BasketReview {
  const label = paymentLabel(methodId, review.so);
  if (!label) return review;
  const message = review.so
    ? `Waxaan doorbidayaa ${label}. Fadlan xaqiiji in habkan la heli karo.`
    : `I prefer ${label}. Please confirm whether this payment method is available.`;
  return { ...review, payment: label, note: message + " " + review.note };
}

// Staff may customize the greeting and item placement. Reference, payment
// status, charges and destination remain under the customer's control.
export function publishedBasketCopy(value: unknown, so: boolean): string | undefined {
  if (!value || typeof value !== "object") return;
  const config = value as { version?: unknown; basket?: { en?: unknown; so?: unknown } };
  const copy = config.basket?.[so ? "so" : "en"];
  if (config.version !== 1 || typeof copy !== "string" || Array.from(copy).length > 600 ||
      !copy.includes("{items}") || /[{}]/.test(copy.replace(/\{(?:items|total)\}/g, "")) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(copy)) return;
  return copy.trim();
}

export function basketLink(review: BasketReview, reference: string, template?: string) {
  const { so, lines, city, method, rows, title, note, pieces, subtotalWithFee, freight } = review;
  const prefix = `https://wa.me/${WHATSAPP_NUMBER}?text=`;
  const itemText = lines.map(({ title, quantity, amount, variant, source }, i) =>
    `${i + 1}. *${quantity} × ${title}* · ${amount}` +
    ([source, variant].filter(Boolean).length ? "\n    " + [source, variant].filter(Boolean).join(" · ") : "")
  ).join("\n");
  const total = subtotalWithFee || (so ? "Qiime sug" : "By quote");
  const build = (items: string, copy?: string) => {
    const body = copy?.replace(/\{(items|total)\}/g, (_, name) => name === "items" ? items : total) || items;
    const text = [
      `*ChinaSuuq · ${title}*`, reference,
      review.supplierUnits
        ? `${city} · ${method} · ${lines.length} ${so ? "nooc" : lines.length === 1 ? "product" : "products"}`
        : `${city} · ${method} · ${pieces} ${so ? "xabbo" : pieces === 1 ? "piece" : "pieces"}`,
      "", body, "", rows[0].join("  "), rows[1].join("  "),
      `*${so ? "Ka hor rarista" : "Before freight"}  ${total}*`, rows[2].join("  "),
      ...(freight === null ? [] : [rows[3].join("  ")]), "", note,
    ].join("\n");
    return prefix + encodeURIComponent(text);
  };
  // Never include image URLs, delivery addresses, account numbers or phone numbers.
  for (const copy of [template, undefined]) {
    const url = build(itemText, copy);
    if (url.length <= 1850) return { url, shortened: false };
  }
  const prompt = so ? "Liiska oo dhan ayaan PDF ku wadaagi karaa." : "I can share the full item list as a PDF.";
  return { url: build(`${lines.length} ${so ? "nooc" : "lines"} · ${prompt}`), shortened: true };
}
