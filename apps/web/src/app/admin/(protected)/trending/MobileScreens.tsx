"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight, Bell, ChevronLeft, ChevronRight, CircleDollarSign, CreditCard, Package,
  PackageSearch, Pin, PinOff, ShoppingBag, Smartphone, ScanSearch, Images,
} from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { SearchInput, SectionCard, SkeletonBlock } from "@/components/admin/ui";
import { TrendingThumb } from "@/components/admin/trending/bits";
import { fetchBehaviourTrending, pickTitle, PRODUCT_SELECT, toCatalogProduct,
  type CatalogProduct, type Locale, type ProductRow } from "@/lib/catalog";
import { normalizeCnyPerUsd } from "@/lib/fx";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { formatCNY, formatUSD } from "@/lib/utils";
import { MOBILE_DAYS, MOBILE_ROWS, MOBILE_SLOTS, mobileHome, mobilePrice } from "./mobileHome";

const destinations = [
  { icon: Images, title: "Mobile home banners", copy: "Preview and edit banners for 1.0.0 build 7 and later", href: "/admin/mobile/" },
  { icon: ScanSearch, title: "Unified search", copy: "Check keyword, photo and link setup across four marketplaces", href: "/admin/market-search/" },
  { icon: ShoppingBag, title: "Product catalogue", copy: "Edit listings, photos and stock", href: "/admin/products/?status=active&view=grid" },
  { icon: CircleDollarSign, title: "Currency settings", copy: "Manage currency conversion", href: "/admin/settings/?tab=currency" },
  { icon: PackageSearch, title: "Sourcing requests", copy: "Review items sent from marketplaces", href: "/admin/sourcing/" },
  { icon: Package, title: "My orders", copy: "Update customer tracking stages", href: "/admin/orders/" },
  { icon: CreditCard, title: "Payment history", copy: "Review receipts and confirm payments", href: "/admin/payments/" },
  { icon: Bell, title: "Inbox", copy: "Send or recall customer messages", href: "/admin/notifications/" },
];

type Snapshot = ReturnType<typeof mobileHome> & {
  total: number | null;
  rate: number | null;
  rankingFailed: boolean;
};

interface Props {
  lang: Locale;
  setLang: (lang: Locale) => void;
  edit: boolean;
  loadingPins: boolean;
  pinnedRank: Map<string, number>;
  onPin: (product: CatalogProduct) => Promise<boolean>;
  onUnpin: (id: string) => Promise<boolean>;
  onReorder: () => void;
}

export default function MobileScreens({ lang, setLang, edit, loadingPins, pinnedRank, onPin, onUnpin, onReorder }: Props) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [browse, setBrowse] = useState(false);
  const [pending, setPending] = useState<CatalogProduct | null>(null);
  const [saving, setSaving] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const so = lang === "so";

  // A separate read reports failures and the catalogue cap, and mirrors the app's
  // fixed window even if the operator previously changed the web preview settings.
  // Wait for the saved ranks so one refresh reads the catalogue only once.
  useLoaderEffect(async ({ cancelled }) => {
    setLoading(true);
    if (loadingPins) return;
    setFailed(false);
    try {
      const [catalogue, activity, fx] = await Promise.all([
        supabase.from("source_products").select(PRODUCT_SELECT, { count: "exact" })
          .eq("status", "active").limit(MOBILE_ROWS),
        fetchBehaviourTrending(MOBILE_DAYS, MOBILE_SLOTS),
        supabase.rpc("fx_rates"),
      ]);
      if (cancelled()) return;
      if (catalogue.error || !Array.isArray(catalogue.data)) {
        setFailed(true);
        return;
      }
      const products = (catalogue.data as unknown as ProductRow[]).map(row => toCatalogProduct(row));
      setData({
        ...mobileHome(products, activity.rows),
        total: catalogue.count,
        rate: fx.error ? null : normalizeCnyPerUsd(Number(fx.data?.cny_per_usd)),
        rankingFailed: Boolean(activity.error),
      });
    } catch {
      if (!cancelled()) setFailed(true);
    } finally {
      if (!cancelled()) setLoading(false);
    }
  }, [retry, pinnedRank, loadingPins]);

  const rows = useMemo(() => {
    if (!data) return [];
    if (!browse) return data.cards.map(c => c.product);
    const term = search.trim().toLowerCase();
    return term ? data.browse.filter(p =>
      [p.title_english, p.title_somali, p.title_original, p.marketplace, p.category].some(t => t?.toLowerCase().includes(term))
    ) : data.browse;
  }, [data, browse, search]);

  const hasActivity = data?.cards.some(c => c.source === "behaviour");
  const pinCount = data?.cards.filter(c => c.source === "pinned").length ?? 0;
  const activityCount = data?.cards.filter(c => c.source === "behaviour").length ?? 0;
  const marketCount = data?.cards.filter(c => c.source === "bestseller").length ?? 0;
  const heading = browse ? so ? "Eeg Alaabta" : "Browse products"
    : hasActivity ? so ? "Alaabta ugu caansan toddobaadkan" : "Trending this week"
    : pinCount ? so ? "Waxa kuu soo xulnay" : "Picked for you"
    : so ? "Caan ka ah suuqyada Shiinaha" : "Popular on the Chinese marketplaces";
  const capped = data?.total != null ? data.total > MOBILE_ROWS : data?.browse.length === MOBILE_ROWS;
  const stale = !!data && (data.pins.some(p => !pinnedRank.has(p.id)) || (!capped && pinnedRank.size !== data.pins.length));
  const allowed = edit && !loading && !failed && !saving && !stale;
  const removing = !!pending?.curation.featured;
  const valid = !!pending && !!data?.browse.some(p => p.id === pending.id && p.curation.featured === removing)
    && pinnedRank.has(pending.id) === removing && (removing || pinnedRank.size < MOBILE_SLOTS);

  async function confirm() {
    if (!pending || !valid || !allowed) return;
    setSaving(true);
    try {
      if (removing) await onUnpin(pending.id);
      else await onPin(pending);
    } finally {
      setSaving(false);
      setPending(null);
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_310px]">
      <section className="admin-card min-w-0 p-4 sm:p-5" aria-label="Mobile screens">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold"><Smartphone size={19} className="text-[var(--action)]" /> Mobile feed preview</h2>
          <div className="admin-segment" role="group" aria-label="Preview language">
            <button onClick={() => setLang("en")} aria-pressed={!so}>English</button>
            <button onClick={() => setLang("so")} aria-pressed={so}>Soomaali</button>
          </div>
        </header>
        <p className="mt-2 text-xs leading-relaxed text-[var(--admin-text-muted)]">Read-only customer preview based on the app’s 7-day / 20-card rules. Editing controls are staff-only. Phones may show cached cards until refreshed.</p>
        {data && !failed && (
          <div className="mt-4 grid grid-cols-3 gap-1.5 sm:gap-3" aria-label="Preview feed mix">
            {[
              [pinCount, "Staff picks", "bg-orange-50 text-orange-900 border-orange-200"],
              [activityCount, "Activity ranked", "bg-sky-50 text-sky-900 border-sky-200"],
              [marketCount, "Source sales", "bg-amber-50 text-amber-900 border-amber-200"],
            ].map(([count, label, style]) => (
              <div key={label} className={"min-w-0 rounded-xl border p-2 sm:p-3 " + style}>
                <div className="text-xl font-black tabular-nums">{loading ? "…" : count}</div>
                <div className="text-[10px] font-semibold leading-tight sm:text-xs">{label}</div>
              </div>
            ))}
          </div>
        )}
        <div className="my-4 flex flex-wrap items-center justify-between gap-2">
          <div className="admin-segment" role="group" aria-label="App screen">
            <button onClick={() => setBrowse(false)} aria-pressed={!browse}>Home</button>
            <button onClick={() => setBrowse(true)} aria-pressed={browse}>Browse</button>
          </div>
          <button onClick={onReorder} className="admin-btn-outline text-xs">Arrange picks</button>
        </div>
        {browse && <SearchInput value={search} onChange={setSearch} placeholder="Search active products" className="mb-3" />}
        {failed ? (
          <div role="alert" className="my-8 flex flex-wrap items-center justify-between gap-2 text-sm">
            Could not load the mobile catalogue.
            <button className="admin-btn-outline" onClick={() => setRetry(n => n+1)}>Retry</button>
          </div>
        ) : !data ? <SkeletonBlock className="h-72" /> : <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-semibold tracking-tight" lang={lang}>{rows.length ? heading : browse ? "Browse" : "Home"}</h3>
            {rows.length > 1 && <div className="flex gap-1">
              <button className="admin-icon-btn" aria-label="Previous products" onClick={() => track.current?.scrollBy({left: -186})}><ChevronLeft size={18}/></button>
              <button className="admin-icon-btn" aria-label="Next products" onClick={() => track.current?.scrollBy({left: 186})}><ChevronRight size={18}/></button>
            </div>}
          </div>
          {rows.length ? (
            <div key={browse ? search + "-browse" : "home"} ref={track} aria-busy={loading}
              className="flex snap-x snap-mandatory gap-3 overflow-x-auto p-1 pb-3 [scrollbar-width:thin]">
              {rows.map((p, idx) => {
                const source = !browse && data.cards[idx].source;
                const title = pickTitle(p, lang) || (so ? "Alaab" : "Product");
                const money = mobilePrice(p, data.rate);
                const pinned = p.curation.featured;
                const badge = pinned ? so ? "La soo xulay" : "Our pick"
                  : source === "behaviour" ? (so ? "Dhaqdhaqaaq" : "Activity ranked")
                  : source === "bestseller" ? p.sales_count + (so ? " suuqa laga iibiyay" : " source sales") : null;
                return (
                  <article key={p.id} className="w-[min(174px,82%)] shrink-0 snap-start overflow-hidden rounded-xl border border-[var(--admin-border)]">
                    <Link className="block focus-visible:outline-offset-[-3px]" aria-label={"Find in Products — " + title}
                      href={"/admin/products/?status=active&q=" + encodeURIComponent(p.title)}>
                      <div className="relative isolate aspect-[176/208] bg-[var(--admin-surface-2)] text-white" lang={lang}>
                        <TrendingThumb product={p} alt={title} className="absolute inset-0 h-full w-full" rounded="rounded-none" />
                        <div className="absolute inset-0 bg-linear-to-t from-black/90 via-transparent to-black/20" />
                        {badge && <span className="absolute top-2 right-2 rounded-lg bg-black/80 px-2 py-1 text-[11px] font-semibold">{badge}</span>}
                        <strong className="absolute inset-x-3 bottom-3 line-clamp-2 text-sm leading-tight wrap-anywhere">{title}</strong>
                      </div>
                      <div className="flex items-center justify-between gap-1 px-3 py-2 text-[13px] font-semibold" lang={lang}>
                        {money?.usd ? formatUSD(money.usd) : money?.cny ? formatCNY(money.cny) : so ? "Waydii qiimaha" : "Price on request"}
                        <ArrowUpRight size={14} />
                      </div>
                    </Link>
                    <div className="px-2 pb-2">
                      <button className="admin-btn-outline w-full text-xs" onClick={() => setPending(p)}
                        aria-label={(pinned ? "Unpin " : "Pin ") + title}
                        disabled={!allowed || pinnedRank.has(p.id) !== pinned || (!pinned && pinnedRank.size >= MOBILE_SLOTS)}>
                        {pinned ? <PinOff size={14} /> : <Pin size={14} />}
                        {pinned ? "Unpin" : "Pin to Home"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <div className="my-7 rounded-xl bg-[var(--admin-surface-2)] px-4 py-8 text-center text-sm">
            {!data.browse.length ? <>
              <p className="font-semibold">No active products yet</p>
              <p className="mt-1 text-[var(--admin-text-muted)]">Publish a listing to make it available in the app.</p>
              <Link href="/admin/products/" className="admin-btn-outline mt-4">Open catalogue</Link>
            </> : browse ? <>
              <p>No matching live products.</p>
              <button className="admin-btn-outline mt-3" onClick={() => setSearch("")}>Show all products</button>
            </> : <>
              <p>Choose the first product for Home.</p>
              <button className="admin-btn-outline mt-3" onClick={() => setBrowse(true)}>Browse active products</button>
            </>}
          </div>}
          <div className="mt-3 grid gap-1 text-xs leading-relaxed text-[var(--admin-text-muted)]" role="status">
            <strong className="text-[var(--admin-text)]">{loading ? "Refreshing…" : browse
              ? rows.length + " matching listings · sorted by source-market sales"
              : pinCount + " staff picks · " + activityCount + " activity ranked · " + marketCount + " source-market sales · " + (MOBILE_SLOTS - data.cards.length) + " unfilled of " + MOBILE_SLOTS + " slots"}</strong>
            {pinnedRank.size >= MOBILE_SLOTS && <p>All Home slots are pinned. Unpin a product or arrange your first 20 picks.</p>}
            {stale && <p>The saved pins changed. Refresh before editing.</p>}
            {capped && <p>The app loads up to 200 active products. Other devices may load a different set.</p>}
            {data.rankingFailed && <p>Activity ranking unavailable. Showing catalogue picks and marketplace sales.</p>}
            {data.unresolved && <p>Some ranked products are outside this catalogue preview.</p>}
            {!data.rate && rows.some(p => Number(p.priceCnyMin) > 0) && <p>Conversion unavailable. Yuan listings show their original prices.</p>}
            <p>Home fills gaps from seven days of activity, then marketplace sales. Pull down on Home to refresh after saving. Offline phones retain their last sync.</p>
          </div>
        </>}
      </section>
      <SectionCard title="Connected screens" dense>
        {destinations.map(({icon: Icon, title, copy, href}) => (
          <Link key={href} href={href} className="flex items-center gap-3 border-b border-[var(--admin-border)] p-4 hover:bg-[var(--admin-row-hover)]">
            <Icon className="shrink-0 text-[var(--action)]" size={18}/>
            <div className="flex-1"><strong className="block text-sm font-semibold">{title}</strong>
              <span className="block text-xs leading-relaxed text-[var(--admin-text-muted)]">{copy}</span></div>
            <ArrowUpRight size={15} />
          </Link>
        ))}
        <p className="p-4 text-xs leading-relaxed text-[var(--admin-text-muted)]">Saved product picks use existing shared catalogue data. Banner controls require 1.0.0 build 7 or later. A phone can retain cache between refreshes.</p>
      </SectionCard>
      <ConfirmDialog open={pending !== null} loading={saving} danger={removing}
        title={removing ? "Unpin this product?" : "Pin this product to Home?"}
        message={!valid || (!allowed && !saving) ? "The saved picks changed or are refreshing. Close this dialog and check the latest picks."
          : (pending && pickTitle(pending, lang) || "This product") + (removing
            ? " will lose its staff placement and pin note. It may still appear automatically."
            : " will join the shared staff picks on the next refresh.")}
        confirmText={!valid || (!allowed && !saving) ? "Close" : removing ? "Unpin" : "Pin product"}
        onCancel={() => setPending(null)}
        onConfirm={() => valid && allowed ? void confirm() : setPending(null)} />
    </div>
  );
}
