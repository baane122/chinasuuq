"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronRight, Layers, MessageCircle, PanelsTopLeft, Pin, ScanSearch } from "lucide-react";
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

export function StorefrontTools() {
  return (
    <nav className="um-mobile admin-card" aria-label="Storefront tools">
      <Link href="/admin/mobile/" className="um-banners">
        <img src="/images/unified/shopper.webp" width={60} height={60} alt="" />
        <span><strong>Mobile home banners</strong><small>Editor · Build 7+</small></span>
        <ArrowUpRight size={15}/>
      </Link>
      {[
        { href: "/admin/market-search/", title: "Unified search", copy: "4 marketplaces", icon: ScanSearch },
        { href: "/admin/whatsapp/", title: "WhatsApp", copy: "Message templates", icon: MessageCircle },
        { href: "/admin/trending/?tab=mobile", title: "Pinned products", copy: "Home picks", icon: Pin },
        { href: "/admin/landing/", title: "Website studio", copy: "Landing page", icon: PanelsTopLeft },
      ].map(({href, title, copy, icon: Icon}) => (
        <Link href={href} key={href}>
          <span className="um-tool-icon"><Icon size={19}/></span>
          <span><strong>{title}</strong><small>{copy}</small></span>
          <ArrowUpRight size={15}/>
        </Link>
      ))}
    </nav>
  );
}

type Rollup = { marketplace: string; revenue: number; orders: number };

function marketKey(name: string) {
  return name.toLowerCase().replace(/\s/g, "").replace(/^alibaba\.com$/, "alibaba");
}

export default function UnifiedMarkets({ rows, loading, unavailable, href, period }: {
  rows: Rollup[];
  loading: boolean;
  unavailable: boolean;
  href: string;
  period: string;
}) {
  // Keep historical and unattributed sales in the denominator and accessible below the current sources.
  const total = rows.reduce((sum, item) => sum + item.revenue, 0);
  const others = rows.filter(row => !unifiedMarkets.some(m => m.id === marketKey(row.marketplace)));
  const ready = !loading && !unavailable;
  const details = (row: Rollup) => row.orders.toLocaleString() +
    (row.orders === 1 ? " order" : " orders") + " · " + formatUSD(row.revenue);
  const shareOf = (row: Rollup) => Math.round(row.revenue / total * 100);
  return (
    <section className="um-strip admin-card" aria-label="Unified market">
      <header>
        <h2>Orders by marketplace</h2>
        <span>Share of revenue · {period}</span>
        <Link href={href}>View orders <ChevronRight size={14} /></Link>
      </header>
      <div className="um-list">
        {unifiedMarkets.map(({ id, name }) => {
          const row = rows.find(item => marketKey(item.marketplace) === id);
          const detail = loading ? "Updating…" : unavailable ? "Unavailable" : row ? details(row) : "No orders attributed";
          const share = ready && total > 0 ? (row ? shareOf(row) : 0) : null;
          return (
            <Link key={id} className="um-source" href={href + "&app=" + id}
              aria-label={name + " orders · " + detail + (share === null ? "" : " · " + share + "% of revenue")}>
              <span><MarketIcon market={id} size={29}/><strong>{name}</strong><ArrowUpRight size={15}/></span>
              <small>{detail}{share !== null && <b>{share}%</b>}</small>
              {share !== null && <span className="um-share"><i style={{width: Math.min(100, Math.max(0, share)) + "%"}}/></span>}
            </Link>
          );
        })}
      </div>
      {ready && others.length > 0 && <div className="um-other">
        {others.map(row => {
          const id = marketKey(row.marketplace);
          const known = id === "taobao" || id === "dollarstore";
          return (
            <Link key={row.marketplace} href={known ? href + "&app=" + id : href}>
              {known ? <MarketIcon market={id} size={20}/> : <Layers size={16}/>}
              {row.marketplace} · {details(row)}{total > 0 ? " · " + shareOf(row) + "%" : ""}
              <ChevronRight size={14}/>
            </Link>
          );
        })}
      </div>}
    </section>
  );
}
