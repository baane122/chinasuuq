import { Redirect, useLocalSearchParams } from "expo-router";
import { isMarket } from "@/lib/marketApi";

// Compatibility for existing bookmarks and notifications. No customer
// marketplace browser or legacy storefront is mounted at this path.
export default function MarketplaceEntry() {
  const { marketplace, q, link, staff } = useLocalSearchParams<{
    marketplace?: string; q?: string; link?: string; staff?: string;
  }>();
  const id = typeof marketplace === "string" ? marketplace.toLowerCase() : "";
  if (staff === "1" && id) return <Redirect href={{pathname:"/staff/browser/[marketplace]",params:{
    marketplace:id,...(typeof q==="string"?{q:q.slice(0,2048)}:{}),...(typeof link==="string"?{link:link.slice(0,2048)}:{}),
  }}} />;
  const term = typeof link === "string" ? link : typeof q === "string" ? q : "";
  return <Redirect href={{ pathname: "/search", params: {
    ...(isMarket(id) ? { marketplace: id } : {}),
    ...(term ? { q: term.slice(0, 2048) } : {}),
  } }} />;
}
