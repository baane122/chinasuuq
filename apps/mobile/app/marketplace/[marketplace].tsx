import React from "react";
import { Redirect, useLocalSearchParams } from "expo-router";
import { isMarket } from "@/components/home/SearchMarkets";

// Retain old deep links without loading third-party pages or accepting arbitrary URLs.
export default function MarketplaceEntry() {
  const { marketplace } = useLocalSearchParams<{ marketplace?: string }>();
  const id = marketplace?.toLowerCase();
  return <Redirect href={isMarket(id) ? { pathname: "/search", params: { marketplace: id } } : "/search"} />;
}
