"use client";

import { useEffect } from "react";

// Retired admin page. Preserve old bookmarks without exposing the legacy
// seller account interface or touching any existing account records.
export default function RetiredSellerAccounts() {
  useEffect(() => {
    window.location.replace("/admin/market-search/");
  }, []);
  return <p role="status">Opening Unified search…</p>;
}
