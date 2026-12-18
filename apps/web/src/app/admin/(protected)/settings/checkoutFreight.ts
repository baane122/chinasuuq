import { androidDownload } from "@/lib/androidDownload";

// The web deployment includes apk-manifest.json, but not the Expo sources.
// This snapshot mirrors apps/mobile/src/lib/shipping.ts and cart/checkout.tsx.
// Never carry these estimates forward silently when the download changes.
const buildFive = {
  air: { rate: 8.5, days: "7–14", minimum: 15, minimumKg: 0.5 },
  sea: { rate: 2.2, days: "25–35", minimum: 25, minimumKg: 10 },
};

export function checkoutFreight(method: string, build = androidDownload.build) {
  if (build !== "5") return undefined;
  if (method === "air" || method === "sea") return buildFive[method];
  return null;
}

/** Checkout calculates freight per cart line, after quantity is included in the weight. */
export function estimateLine(terms: NonNullable<ReturnType<typeof checkoutFreight>>, kg: number) {
  if (!Number.isFinite(kg) || kg <= 0) return null;
  const cost = Math.max(terms.minimum, Math.max(kg, terms.minimumKg) * terms.rate);
  const rounded = Math.round(cost * 100) / 100;
  return Number.isFinite(rounded) ? rounded : null;
}
