/**
 * Staff-only supplier browser metadata. This is NOT the customer search list.
 * Hosts, entry URLs and currency live in marketplaceRegistry. Customer search
 * exposes only MARKET_IDS in marketApi.ts. Preserve historical sources for
 * authorized manual sourcing and existing records; never advertise them as
 * live unified-search providers.
 */
import { MARKETPLACE_REGISTRY, MARKETPLACE_SLUGS, type MarketplaceSlug } from "@/config/marketplaceRegistry";

export type MarketplaceId = MarketplaceSlug;
export interface StaffMarketplace {
  id: MarketplaceId;
  name: string;
  homeUrl: string;
  icon: number | { uri: string };
  loginWalled: boolean;
}
const icons: Record<MarketplaceId, number> = {
  "1688": require("../../assets/marketplaces/1688.webp"),
  taobao: require("../../assets/marketplaces/taobao.webp"),
  yiwugo: require("../../assets/marketplaces/yiwugo.webp"),
  chinagoods: require("../../assets/marketplaces/chinagoods.webp"),
  dollarstore: require("../../assets/marketplaces/dollarstore.webp"),
};
export const STAFF_MARKETPLACES: StaffMarketplace[] = MARKETPLACE_SLUGS.map(id => ({
  id, name: MARKETPLACE_REGISTRY[id].name, homeUrl: MARKETPLACE_REGISTRY[id].baseUrl,
  icon: icons[id], loginWalled: id === "taobao" || id === "yiwugo",
}));

export function getStaffMarketplace(id: string): StaffMarketplace {
  const market = STAFF_MARKETPLACES.find(entry => entry.id === id);
  if (!market) throw new Error("Unknown staff marketplace");
  return market;
}
