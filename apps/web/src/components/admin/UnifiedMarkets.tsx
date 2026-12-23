"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronRight, PanelsTopLeft, ScanSearch } from "lucide-react";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { formatUSD } from "@/lib/utils";
import "./unified-markets.css";

export const unifiedMarkets = [
  { id: "1688", name: "1688" },
  { id: "alibaba", name: "Alibaba.com" },
  { id: "yiwugo", name: "YiwuGo" },
  { id: "chinagoods", name: "ChinaGoods" },
] as const;

export function MarketIcon({ market, size = 30 }: { market: string; size?: number }) {
  if (market === "alibaba") return (
    <span aria-hidden className="um-alibaba" style={{ width: size, height: size, fontSize: size * .65 }}>A</span>
  );
  return <img src={"/markets/" + market + ".webp"} width={size} height={size} alt="" className="um-logo" />;
}

type Rollup = { marketplace: string; revenue: number; orders: number };

export function marketKey(name: string) {
  return name.toLowerCase().replace(/\s/g, "").replace(/^alibaba\.com$/, "alibaba");
}

export default function UnifiedMarkets({ rows, loading, unavailable, href, period }: {
  rows: Rollup[];
  loading: boolean;
  unavailable: boolean;
  href: string;
  period: string;
}) {
  const permissions = useAdminPermissions();
  const canManage = permissions.isSuperAdmin || (!permissions.checksFailed && permissions.grants.has("manage_roles"));
  return (
    <section className="um-strip admin-card" aria-label="Unified market">
      <header>
        <h2>Unified market</h2>
        <span>Orders by source · {period}</span>
        <Link href={canManage ? "/admin/settings/?tab=marketplaces" : "/admin/marketplaces/"}>
          <ScanSearch size={16}/>{canManage ? "Search controls" : "Seller accounts"}<ChevronRight size={14} />
        </Link>
      </header>
      <div className="um-list">
        {unifiedMarkets.map(({ id, name }) => {
          const row = rows.find(item => marketKey(item.marketplace) === id);
          const detail = loading ? "Updating…" : unavailable ? "Unavailable" : row
            ? row.orders.toLocaleString() + (row.orders === 1 ? " order" : " orders") + " · " + formatUSD(row.revenue)
            : "No orders attributed";
          return (
            <Link key={id} className="um-source" href={href + "&app=" + id} aria-label={name + " orders · " + detail}>
              <MarketIcon market={id} size={34} />
              <span><strong>{name}</strong><small>{detail}</small></span>
              <ArrowUpRight size={15}/>
            </Link>
          );
        })}
        <Link href="/admin/landing/" className="um-studio">
          <span><PanelsTopLeft size={19}/>Landing studio</span>
          <small>{canManage ? "Edit website" : "Review website"} <ArrowUpRight size={14}/></small>
          <img src="/images/market/hero.webp" alt="" />
        </Link>
      </div>
    </section>
  );
}
