import { basketText } from "@/api/whatsappTemplates";
import type { CartItem, Locale } from "@/types";
import { getShippingEstimates, knownWeightKg } from "@/lib/shipping";
import { formatUSD, WHATSAPP_NUMBER } from "@/lib/utils";
import {
  estimateFreight, priceBasket, priceCurrentBasket, reviewedCheckout, type Destination, type FreightMode, type Basket,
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
  if (basket.kind === "quote") {
    return so ? "Dalab ka bilaabma $2,000 wuxuu u baahan yahay qiime gaar ah. Khidmadda waa 4–5% marka la isla oggolaado."
      : "Orders of $2,000 or more need a quote. The 4–5% fee is agreed separately.";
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

export function reviewBasket(items: readonly CartItem[], rate: number, city: Destination, mode: FreightMode, locale: Locale, feeRate: number) {
  const so = locale === "so";
  const l = (en: string, somali: string) => so ? somali : en;
  const basket = reviewedCheckout ? priceBasket(items, rate) : priceCurrentBasket(items, feeRate);
  const current = reviewedCheckout ? null : releaseShipping(items)[mode];
  const freight = reviewedCheckout ? estimateFreight(items, city, mode)
    : current === null ? null : Math.round(current * 100);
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
    const source = clean(p.marketplace, 30);
    const unit = basket.units[i] ?? (reviewedCheckout ? priceBasket([item], rate)
      : priceCurrentBasket([item], feeRate)).units[0];
    const quantity = Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 100_000 ? item.quantity : 0;
    const src = p.images?.[0];
    const image = typeof src === "string" && /^https:\/\//i.test(src) ? src : "";
    return {
      id: item.id, title, variant, source, image, quantity,
      each: unit && quantity ? usd(unit) : unknown,
      amount: unit && quantity ? reviewedCheckout ? usd(unit * quantity) : formatUSD(item.price_usd_estimated * quantity) : unknown,
    };
  });
  const rateText = basket.kind === "ready" ? ` · ${basket.percent}%` : basket.kind === "quote" ? " · 4–5%" : "";
  const rows = [
    [l("Goods", "Alaabta"), basket.kind === "invalid" ? unknown : usd(basket.goods)],
    [l("Service fee", "Khidmadda") + rateText, basket.kind === "ready" ? usd(basket.fee) : unknown],
    [l("Est. freight", "Qiyaasta rarista"), freight === null ? unknown : usd(freight)],
    [l("Est. total", "Wadarta qiyaasta"), basket.kind === "ready" && freight !== null ? usd(basket.total + freight) : unknown],
  ];
  return {
    basket, city, mode, method, freight, lines, rows, quote, so, invalidQuantity,
    title: quote ? l("Quote request","Codsi qiime") : l("Basket estimate","Qiyaasta dalabka"),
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
  return { ...review, note: message + " " + review.note };
}

// The public chat link carries no customer identifier, contact details or wallet numbers.
export function basketLink(review: BasketReview, reference: string, template: string) {
  const { so, lines, city, method, rows, title, note } = review;
  const prefix = `https://wa.me/${WHATSAPP_NUMBER}?text=`;
  const build = (body: string) => prefix + encodeURIComponent([
    `*ChinaSuuq · ${title}*`, reference, `${city} · ${method}`, "",
    body, "", ...rows.map(pair => pair.join("  ")), "", note,
  ].join("\n"));
  const items = lines.map(({title, quantity, amount, variant, source}) =>
    `${quantity} × ${title} (${[source,variant].filter(Boolean).join(" · ")}) — ${amount}`
  ).join("\n");
  const total = rows[rows.length - 1][1];
  // Preserve the item list and totals before the editable greeting if the
  // encoded URL would exceed the existing handoff limit.
  const fit = (body: string) => {
    const url = build(basketText(template, body, total));
    return url.length <= 1850 ? url : build(body);
  };
  const full = fit(items);
  if (full.length <= 1850) return { url: full, shortened: false };
  const prompt = so ? "Waxaan PDF ku soo diri karaa liiska oo dhan." : "I can share the complete item list as a PDF.";
  return { url: fit(`${lines.length} ${so ? "nooc" : "lines"} · ${prompt}`), shortened: true };
}
