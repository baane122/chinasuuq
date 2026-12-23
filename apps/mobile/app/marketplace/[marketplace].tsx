import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { isMarket } from "@/components/home/SearchMarkets";
import { useAuthStore } from "@/store/auth";
import { isStaffRole } from "@/lib/roles";
import StaffMarketplaceBrowser from "@/components/staff/StaffMarketplaceBrowser";

// Only the existing staff tools use the managed browser. Customers always
// enter native search, including when opening older category or item links.
export default function MarketplaceEntry() {
  const { marketplace, q, link, staff } = useLocalSearchParams<{
    marketplace?: string; q?: string; link?: string; staff?: string;
  }>();
  const user = useAuthStore(s => s.user);
  if (staff === "1" && user && isStaffRole(user.role) && typeof marketplace === "string") {
    return <StaffMarketplaceBrowser key={user.id} />;
  }
  const id = typeof marketplace === "string" ? marketplace.toLowerCase() : "";
  const term = typeof link === "string" ? link : typeof q === "string" ? q : "";
  return <Redirect href={{ pathname: "/search", params: {
    ...(isMarket(id) ? { marketplace: id } : {}),
    ...(term ? { q: term.slice(0, 2048) } : {}),
  } }} />;
}
