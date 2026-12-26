import { z } from "zod";
import { unifiedMarketIds } from "./unifiedMarkets";

export const LANDING_KEY = "landing_page_v1";
export const heroSources = {
  shopper: "/images/market/guangzhou.webp",
  classic: "/images/unified/shopper.webp",
} as const;
export const maxLengths = {
  headline: 32, accent: 32, body: 190, cta: 26, businessTitle: 60, businessBody: 240,
} as const;
const copy = (key: keyof typeof maxLengths) => z.string().trim().min(1).max(maxLengths[key]);
const language = z.object({
  headline: copy("headline"), accent: copy("accent"), body: copy("body"), cta: copy("cta"),
  businessTitle: copy("businessTitle"), businessBody: copy("businessBody"),
}).strict();

// A fixed action and artwork list keeps arbitrary redirects, scripts and third-party assets out of published copy.
export const landingSchema = z.object({
  en: language, so: language, action: z.enum(["download", "quote", "whatsapp"]),
  motion: z.boolean(), showBusiness: z.boolean(), showHelp: z.boolean(),
  hero: z.enum(["shopper", "classic"]),
  featuredMarket: z.enum(unifiedMarketIds),
}).strict();
export type LandingContent = z.infer<typeof landingSchema>;

export const defaultLanding: LandingContent = {
  en: {
    headline: "Four markets.", accent: "One app.",
    body: "Shop from China in Somali or English. Get a quote in dollars, pay locally and track your delivery to Somalia.",
    cta: "Get a free quote",
    businessTitle: "Stock your shop in one shipment.",
    businessBody: "Tell us what sells in your shop. We’ll compare supplier prices, check minimum quantities and pack purchases from different sellers together in Yiwu.",
  },
  so: {
    headline: "Afar suuq.", accent: "Hal app.",
    body: "Shiinaha wax kaga iibso af Soomaali ama Ingiriisi. Qiimaha ku hel doolar, lacagta ku bixi gudaha dalka, lana soco rarkaaga ilaa Soomaaliya.",
    cta: "Codso qiime",
    businessTitle: "Alaabta dukaankaaga hal mar ku soo raro.",
    businessBody: "Noo sheeg alaabta aad iibiso. Waxaan isbarbardhigeynaa qiimaha iyo tirada ugu yar ee laga dalban karo iibiyeyaasha, kaddibna alaabta ayaan kuugu wada xireynaa Yiwu.",
  },
  hero: "shopper", action: "quote", motion: true, showBusiness: true,
  showHelp: true, featuredMarket: "1688",
};
