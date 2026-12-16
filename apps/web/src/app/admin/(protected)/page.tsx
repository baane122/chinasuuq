"use client";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  AlertCircle,
  Boxes,
  ArrowUpRight,
  Plus,
  ChevronRight,
  Clock3,
  CreditCard,
  DollarSign,
  Download,
  Layers,
  Package,
  RefreshCw,
  ShoppingCart,
  Ship,
  Users,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PageHeader, SectionCard } from "@/components/admin/ui";
import { cn } from "@/lib/utils";
import { STATUS_COLORS, chartPalette, marketplaceStyle } from "@/lib/admin/theme";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { useToast } from "@/components/admin/Toast";
import { supabase } from "@/lib/supabase";
import { formatUSD } from "@/lib/utils";
import { fetchPinnedProducts, type CatalogProduct } from "@/lib/catalog";
import { ORDERS_CSV_COLUMNS, downloadCsv, stamp, toCsv } from "@/lib/admin/csv";
import { useLiveVersion } from "@/lib/admin/live-store";
import {
  adminErrorMessage,
  getAdminKpis,
  getAdminOrderStatusCounts,
  getAdminRevenueByMarketplace,
  getAdminRevenueDaily,
  kpiValue,
  listOrders,
  type KpiMap,
} from "@/lib/admin/supabase-data";

/* ─── Types ──────────────────────────────────────────────────────── */
interface RecentOrder {
  id: string;
  order_number: string;
  customer_name: string;
  city: string;
  total: number;
  status: string;
  payment_status: string;
  created_at: string;
}

interface ActivityEvent {
  id: string;
  title: string;
  type: string;
  created_at: string;
}

interface DailyRevenue {
  date: string;
  label: string;
  amount: number;
  /** Order count behind that day's revenue — exported with the CSV. */
  orders: number;
}

interface OrderStatusCount {
  status: string;
  count: number;
  color: string;
}

interface TopProduct {
  id: string;
  title: string;
  title_english: string;
  marketplace: string;
  sales_count: number;
  price_usd_estimated: number;
  source_images?: string[] | null;
}

interface LowStockProduct {
  id: string;
  title: string;
  title_english: string;
  marketplace: string;
  stock_status: string;
  source_images?: string[] | null;
}

interface TopCategory {
  id: string;
  name: string;
  slug: string;
  image_url: string | null;
  /** Counted live from source_products.category_id — the categories table has
   *  no stored product_count. Null means the count query failed, i.e. unknown. */
  product_count: number | null;
}

/**
 * Each counter is a head-count query, and a head-count that fails returns
 * `count: null` rather than throwing. Reporting that as 0 told staff there were
 * no low-stock items when the real answer was "the query broke", which is the
 * fabricated-metric failure this dashboard was rebuilt to remove. null means
 * unknown and renders as an em dash.
 */
interface LiveOps {
  inTransit: number | null;
  lowStock: number | null;
  pendingSourcing: number | null;
  unreadNotifications: number | null;
}

interface MarketplaceRevenue {
  marketplace: string;
  revenue: number;
  orders: number;
  color: string;
  icon: string;
}

/* ─── Date range ────────────────────────────────────────────────── */
type RangeKey = "24h" | "7d" | "30d" | "90d" | "all";

/**
 * One window drives every range-filtered chart on the page (revenue daily,
 * status donut, marketplace breakdown). `days: null` is "All".
 *
 * There is no unfiltered server mode: the admin_* rollup RPCs clamp their
 * window with least(coalesce(p_days, …), 365) and read NULL as their default,
 * so "All" is served as the RPC's full 365-day window (see rpcDays below).
 * A truly unbounded query would need a migration, which this page cannot ship.
 */
const DATE_RANGES: {
  key: RangeKey;
  label: string;
  days: number | null;
  heading: string;
  caption: string;
}[] = [
  { key: "24h", label: "24h", days: 1, heading: "Last 24 Hours", caption: "the last 24 hours" },
  { key: "7d", label: "7d", days: 7, heading: "Last 7 Days", caption: "the last 7 days" },
  { key: "30d", label: "30d", days: 30, heading: "Last 30 Days", caption: "the last 30 days" },
  { key: "90d", label: "90d", days: 90, heading: "Last 90 Days", caption: "the last 90 days" },
  {
    key: "all",
    label: "1y",
    days: null,
    heading: "Last 365 Days",
    // Honest: the server caps the rollup window at 365 days.
    caption: "the last 365 days",
  },
];

function rangeOf(key: RangeKey) {
  return DATE_RANGES.find((r) => r.key === key) ?? DATE_RANGES[1];
}

/** Wire value for the rollup RPCs — see the DATE_RANGES comment for "All". */
const rpcDays = (days: number | null) => days ?? 365;

/* ─── Per-widget CSV columns ────────────────────────────────────── */
/** Daily revenue chart rows, as fetched from admin_revenue_daily. */
const REVENUE_CSV_COLUMNS: { header: string; value: (row: DailyRevenue) => unknown }[] = [
  { header: "Date", value: (r) => r.date },
  { header: "Day", value: (r) => r.label },
  { header: "Orders", value: (r) => r.orders },
  { header: "Revenue USD", value: (r) => r.amount },
];

const STATUS_CSV_COLUMNS: { header: string; value: (row: OrderStatusCount & { share: number }) => unknown }[] = [
  { header: "Status", value: (r) => r.status },
  { header: "Orders", value: (r) => r.count },
  { header: "Share %", value: (r) => r.share },
];

/* ─── Presentation maps for server-side buckets ─────────────────── */
/* STATUS_COLORS, MARKETPLACE_STYLE and marketplaceStyle moved to
   lib/admin/theme.ts so the donut/bar hex literals live once, mapped to the
   @theme tokens in globals.css instead of raw hex scattered through the page.
   Imported below alongside the rest. */

/**
 * Which failures are worth re-attempting without asking the operator.
 *
 * A stale PostgREST schema cache surfaces as "Could not find the function
 * public.admin_kpis() in the schema cache" (PGRST202) right after a migration is
 * applied, and a cold connection or a flaky edge shows up as a fetch/network
 * error or a 5xx. Both clear themselves seconds later. Anything else — a missing
 * grant, a broken signature — will not, so it must not retry.
 */
const TRANSIENT_ERROR =
  /schema cache|PGRST202|PGRST106|failed to fetch|fetch failed|networkerror|network request failed|load failed|service unavailable|bad gateway|gateway time-?out|too many requests|\b50[0234]\b|timed out|timeout/i;

/** How long to wait before the single automatic re-attempt. */
const AUTO_RETRY_DELAY_MS = 4000;

function weekdayLabel(day: string) {
  const d = new Date(`${day}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? day.slice(5)
    : d.toLocaleDateString("en-US", { weekday: "short" });
}

// The admin drill-down must use the exact database stage, including inspection,
// customs and pickup. Customer tracking groups several of these stages.
function PerformancePlot({ data, loading, href, download }: {
  data: DailyRevenue[]; loading: boolean; href: string; download: () => void;
}) {
  const [mode, setMode] = useState<"amount" | "orders">("amount");
  const [point, setPoint] = useState<number | null>(null);
  const format = (n: number) => mode === "amount" ? formatUSD(n) : n.toLocaleString();
  const values = data.map(d => d[mode]);
  const max = Math.max(...values, 0);
  const step = Math.pow(10, Math.floor(Math.log10(max || 1)) - 1);
  const ceiling = mode === "orders" ? Math.max(4, Math.ceil(max / 4) * 4) : Math.max(1, Math.ceil(max / (4 * step)) * 4 * step);
  const x = (i: number) => data.length < 2 ? 50 : i / (data.length - 1) * 100;
  const y = (i: number) => 100 - values[i] / ceiling * 100;
  const path = data.map((_, i) => (i ? "L" : "M") + x(i) + "," + y(i)).join(" ");
  const current = point === null ? data.length - 1 : Math.min(point, data.length - 1);
  const day = data[current];
  const label = (d: DailyRevenue) => new Date(d.date + "T00:00:00Z")
    .toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const tickCount = data.length === 7 ? 7 : Math.min(data.length, 5);
  const ticks = Array.from({ length: tickCount }, (_, i) => Math.round(i * (data.length - 1) / Math.max(tickCount - 1, 1)));
  const summary = values.reduce((sum, n) => sum + n, 0);
  return <section className="admin-card volume-plot" aria-label="Sales performance">
    <header>
      <div className="plot-switch" role="group" aria-label="Chart measure">
        {(["amount", "orders"] as const).map(m => <button key={m} aria-pressed={m === mode}
          onClick={() => setMode(m)}>{m === "amount" ? "Revenue" : "Orders"}</button>)}
      </div>
      <button className="admin-icon-btn" aria-label="Download daily totals" title="Download daily totals" disabled={loading || !day}
        onClick={download}><Download size={16}/></button>
    </header>
    <div className="plot-head">
      <strong>{day && !loading ? format(summary) : "—"}</strong>
      {day && <span>{label(data[0])}{data.length > 1 && " – " + label(data[data.length - 1])}</span>}
    </div>
    {!day || loading ? <div className="plot-blank">{loading ? "Loading totals…" : "No daily figures for this period"}</div> :
    <div className="plot-wrap">
      <div className="plot-frame">
        {[0, 1, 2, 3, 4].map(i => <div key={i} className="plot-rule" style={{ top: i * 25 + "%" }}>
          <span>{(ceiling * (1-i/4)).toLocaleString("en", { notation: "compact", maximumFractionDigits: 2 })}</span>
        </div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="daily-shade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24"/><stop offset="1" stopColor="currentColor" stopOpacity=".015"/>
          </linearGradient></defs>
          {data.length > 1 && <>
            <path d={path + " L100,100 L0,100 Z"} fill="url(#daily-shade)"/>
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
          </>}
        </svg>
        {ticks.map(i => <span key={i} className="plot-tick" style={{ left: x(i) + "%", transform: "translateX(-" + x(i) + "%)" }}>
          {data.length === 7 ? data[i].label : label(data[i])}
        </span>)}
        <i className="plot-cross" style={{ left: x(current) + "%" }}/>
        <i className="plot-dot" style={{ left: x(current) + "%", top: y(current) + "%" }}/>
        <input type="range" aria-label="Inspect a day" min="0" max={data.length-1} value={current}
          aria-valuetext={label(day) + ", " + format(values[current])}
          onPointerMove={e => {
            if (e.pointerType !== "mouse") return;
            const rect = e.currentTarget.getBoundingClientRect();
            setPoint(Math.max(0, Math.round((e.clientX - rect.left) / rect.width * (data.length-1))));
          }} onChange={e => setPoint(e.currentTarget.valueAsNumber)}/>
      </div>
    </div>}
    <footer>
      {day && !loading && <Link href={`/admin/orders?from=${day.date}&to=${day.date}`} title="Open orders for this day">
        <span>{label(day)}</span> <b>{format(values[current])}</b> <ArrowUpRight size={14}/>
      </Link>}
      <Link href={href}>View period <ChevronRight size={14}/></Link>
    </footer>
  </section>;
}

function OrderStatusDonut({ data, href }: { data: OrderStatusCount[]; href: string }) {
  const total = data.reduce((s, d) => s + d.count, 0);
  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 58;
  const stroke = 16;
  const circumference = 2 * Math.PI * radius;

  /* Offsets are derived up front, not accumulated inside the render pass: the
     old `accumulated += pct` mutates a local while JSX is being produced, so a
     second render (hover, a realtime bump) restarted the ring at a stale sum
     and every slice shifted. */
  const slices = data.reduce<{
    rows: { key: string; color: string; dashLen: number; dashOff: number }[];
    consumed: number;
  }>(
    (acc, d) => {
      if (!total || !d.count) return acc;
      const pct = d.count / total;
      acc.rows.push({
        key: d.status,
        color: d.color,
        dashLen: circumference * pct,
        dashOff: circumference * acc.consumed,
      });
      acc.consumed += pct;
      return acc;
    },
    { rows: [], consumed: 0 }
  ).rows;

  return (
    <div className="stage-breakdown">
      {/* The whole donut is one jump: every slice is an order, so any slice
          leads to the same place — the Orders queue. */}
      <Link
        href={href}
        aria-label="View all orders"
        title="View all orders"
        className="group relative block shrink-0 transition-opacity hover:opacity-90"
      >
        <svg width={size} height={size} className="-rotate-90 transform">
          {/* Track: keeps the ring readable when slices are thin */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="var(--admin-surface-3)"
            strokeWidth={stroke}
          />
          {slices.map((d) => (
            <circle
              key={d.key}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={d.color}
              strokeWidth={stroke}
              strokeDasharray={`${Math.max(d.dashLen - 2, 0)} ${circumference - Math.max(d.dashLen - 2, 0)}`}
              strokeDashoffset={-d.dashOff}
              strokeLinecap="butt"
              className="transition-all duration-700 ease-out"
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="admin-num text-[25px] font-bold leading-none text-[var(--admin-text)]">
            {total}
          </span>
          <span className="mt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--admin-text-faint)]">
            Total
          </span>
        </div>
      </Link>

      <div className="flex min-w-0 flex-[1_1_155px] flex-col gap-0.5">
        {total === 0 && (
          <p className="text-center text-[12.5px] text-[var(--admin-text-faint)]">No orders in this window.</p>
        )}
        {data.map((d) => (
          <Link
            key={d.status}
            href={`${href}&status=${encodeURIComponent(d.status)}`}
            title={`View ${d.status.replace(/_/g, " ")} orders`}
            className="group flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--admin-hover)]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full ring-2 ring-inset ring-black/[0.04]"
              style={{ backgroundColor: d.color }}
            />
            <span className="truncate text-[12px] capitalize text-[var(--admin-text-muted)]">
              {d.status.replace(/_/g, " ")}
            </span>
            <span className="admin-num ml-auto shrink-0 text-[12px] font-bold text-[var(--admin-text)]">
              {d.count}
            </span>
            <ChevronRight className="h-3 w-3 shrink-0 text-[var(--admin-text-faint)] opacity-0 transition-opacity group-hover:opacity-100" />
          </Link>
        ))}
      </div>
    </div>
  );
}

/* ─── Marketplace revenue breakdown ─────────────────────────────── */
function MarketplaceBreakdown({ data }: { data: MarketplaceRevenue[] }) {
  const max = Math.max(...data.map((d) => d.revenue), 1);
  const total = data.reduce((s, d) => s + d.revenue, 0);
  return (
    <div className="space-y-1">
      {data.map((d) => {
        const pct = (d.revenue / max) * 100;
        const share = total > 0 ? Math.round((d.revenue / total) * 100) : 0;
        return (
          <Link
            key={d.marketplace}
            href="/admin/orders"
            title={`View ${d.marketplace} orders`}
            className="group block space-y-1.5 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--admin-hover)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-[15px] leading-none">{d.icon}</span>
                <span className="truncate text-[12.5px] font-semibold text-[var(--admin-text)]">
                  {d.marketplace}
                </span>
                <span className="admin-num shrink-0 rounded-md bg-[var(--admin-surface-2)] px-1.5 py-px text-[10px] font-bold text-[var(--admin-text-faint)]">
                  {d.orders}
                </span>
              </div>
              <div className="flex shrink-0 items-baseline gap-1.5">
                <span className="admin-num text-[12.5px] font-bold text-[var(--admin-text)]">
                  {formatUSD(d.revenue)}
                </span>
                <span className="admin-num w-7 text-right text-[10px] font-medium text-[var(--admin-text-faint)]">
                  {share}%
                </span>
              </div>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-[var(--admin-surface-3)]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(pct, 2)}%` }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full opacity-90 transition-opacity group-hover:opacity-100"
              >
                {/* background color on a plain child: framer-motion's typed
                    MotionStyle rejects non-motion CSS props like
                    backgroundColor under the locked next/typescript versions */}
                <div
                  className="h-full w-full rounded-full"
                  style={{ backgroundColor: d.color }}
                />
              </motion.div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/* ─── Live activity feed ────────────────────────────────────────── */
const ACTIVITY_ICONS: Record<string, { icon: LucideIcon; color: string }> = {
  order: {
    icon: ShoppingCart,
    color: "bg-brand-50 text-brand-600 dark:bg-brand-500/12 dark:text-brand-400",
  },
  payment: {
    icon: CreditCard,
    color: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/12 dark:text-emerald-400",
  },
  shipment: {
    icon: Ship,
    color: "bg-sky-50 text-sky-600 dark:bg-sky-500/12 dark:text-sky-400",
  },
  customer: {
    icon: Users,
    color: "bg-violet-50 text-violet-600 dark:bg-violet-500/12 dark:text-violet-400",
  },
  product: {
    icon: Package,
    color: "bg-amber-50 text-amber-600 dark:bg-amber-500/12 dark:text-amber-400",
  },
  system: {
    icon: Zap,
    color: "bg-[var(--admin-surface-2)] text-[var(--admin-text-muted)]",
  },
};

/** "3m ago" from an ISO timestamp, given the render's clock. */
function timeAgo(dateStr: string, now: number) {
  const diff = now - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  /* `now` is sampled once per render instead of calling Date.now() inside the
     row renderer. Reading the clock while rendering is not pure — two rows in
     the same pass could disagree, and React may re-render a component on a
     different tick than its parent and print a different age for one event.
     Sampling here keeps the whole list on one timestamp. */
  const [now] = useState(() => Date.now());
  const typeIcons = ACTIVITY_ICONS;

  return (
    <div className="max-h-[380px] space-y-0.5 overflow-y-auto pr-1">
      {events.length === 0 && (
        <p className="py-8 text-center text-[12.5px] text-[var(--admin-text-faint)]">
          No recent activity
        </p>
      )}
      {events.map((e, i) => {
        const cfg = typeIcons[e.type] || typeIcons.system;
        const Icon = cfg.icon;
        return (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: Math.min(i * 0.03, 0.35), duration: 0.25 }}
            className="flex items-start gap-2.5 rounded-lg p-2 transition-colors hover:bg-[var(--admin-hover)]"
          >
            <div
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                cfg.color
              )}
            >
              <Icon className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] leading-snug text-[var(--admin-text)]">{e.title}</p>
              <p className="mt-0.5 text-[10.5px] text-[var(--admin-text-faint)]">
                {timeAgo(e.created_at, now)}
              </p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

/* ─── Main Dashboard ────────────────────────────────────────────── */
export default function AdminDashboard() {
  const [metrics, setMetrics] = useState<KpiMap>({});
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [recentOrdersFailed, setRecentOrdersFailed] = useState(false);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  /* The staff-picked shelf, read the same way the home page reads it, so this
   * card cannot describe a pin as trending or an empty shelf as a broken read. */
  const [trendingPins, setTrendingPins] = useState<CatalogProduct[]>([]);
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [dailyRevenue, setDailyRevenue] = useState<DailyRevenue[]>([]);
  const [statusError, setStatusError] = useState(false);
  const [orderStatusCounts, setOrderStatusCounts] = useState<OrderStatusCount[]>([]);
  const [marketplaceRevenue, setMarketplaceRevenue] = useState<MarketplaceRevenue[]>([]);
  const [topCategories, setTopCategories] = useState<TopCategory[]>([]);
  const [ops, setOps] = useState<LiveOps>({
    inTransit: null,
    lowStock: null,
    pendingSourcing: null,
    unreadNotifications: null,
  });
  const [lowStockProducts, setLowStockProducts] = useState<LowStockProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /* The shell owns the single realtime channel; this page only refetches when a
   * debounced burst lands, so a five-row order write causes one reload. */
  const liveVersion = useLiveVersion();
  const requestId = useRef(0);
  /* Auto-retries spent on the current failure. A ref, not state: nothing about
   * it needs a render, and the effect below must see the count it just wrote.
   * Reset only by a load that reports no error, so one failure can never buy
   * more than one silent re-attempt. */
  const autoRetriesRef = useRef(0);

  /* ─── Date range (drives every range-filtered chart) ─────────── */
  const [rangeKey, setRangeKey] = useState<RangeKey>("7d");
  const activeRange = rangeOf(rangeKey);
  const rangeDays = activeRange.days;
  // Status RPCs use a rolling interval. Revenue bars use calendar days.
  const [statusFrom, setStatusFrom] = useState("");
  const statusHref = `/admin/orders?from=${encodeURIComponent(statusFrom)}`;
  const revenueHref = dailyRevenue.length
    ? `/admin/orders?from=${dailyRevenue[0].date}&to=${dailyRevenue[dailyRevenue.length - 1].date}`
    : "/admin/orders";

  const toast = useToast();

  /* Per-widget CSV exports — client-side, the rows are already in state. */
  const exportRevenueCsv = () => {
    if (dailyRevenue.length === 0) return;
    downloadCsv(
      `chinasuuq-revenue-daily-${rangeKey}-${stamp()}`,
      toCsv(REVENUE_CSV_COLUMNS, dailyRevenue)
    );
    toast.success(`Exported ${dailyRevenue.length} days of revenue`);
  };

  const exportStatusCsv = () => {
    if (orderStatusCounts.length === 0) return;
    const total = orderStatusCounts.reduce((s, d) => s + d.count, 0);
    const rows = orderStatusCounts.map((d) => ({
      ...d,
      share: total > 0 ? Math.round((d.count / total) * 100) : 0,
    }));
    downloadCsv(
      `chinasuuq-orders-by-status-${rangeKey}-${stamp()}`,
      toCsv(STATUS_CSV_COLUMNS, rows)
    );
    toast.success(`Exported ${rows.length} status buckets`);
  };

  const exportRecentOrdersCsv = () => {
    if (recentOrders.length === 0) return;
    downloadCsv(
      `chinasuuq-recent-orders-${stamp()}`,
      toCsv(ORDERS_CSV_COLUMNS, recentOrders)
    );
    toast.success(`Exported ${recentOrders.length} recent orders`);
  };

  // Display settled values immediately. Missing metrics are not zeroes.
  const metric = (key: string, currency = false) => {
    if (!metrics[key]) return "—";
    const value = kpiValue(metrics, key);
    return currency ? formatUSD(value) : value.toLocaleString();
  };

  /**
   * undefined = the metric has not loaded yet, so StatCard hides the row.
   * null      = loaded, but there is no previous period to compare against.
   */
  const deltaOf = (metric: string) =>
    metrics[metric] ? metrics[metric].deltaPct : undefined;

  /* Fetch all dashboard data */
  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      /* The shell will not render this page until its own auth check has
       * resolved, but getSession() is the same await edgeFetch uses: doing it
       * here turns "the RPCs raced the session restore" from an assumption into
       * a guarantee, at the cost of one already-cached promise. */
      await supabase.auth.getSession();
      /* One window for every rollup: the segmented control's `days` (null =
       * All) flows into all three RPCs through rpcDays — see DATE_RANGES for
       * why All maps to the RPCs' 365-day maximum. */
      const span = rpcDays(rangeDays);
      const since = new Date(Date.now() - span * 86_400_000).toISOString();
      const [kpiRes, dailyRes, statusRes, mpRes, ordersRes, productsRes, notifRes, pinsRes] =
        await Promise.all([
          getAdminKpis(),
          getAdminRevenueDaily(span),
          getAdminOrderStatusCounts(span),
          getAdminRevenueByMarketplace(span),
          listOrders({ pageSize: 8 }),
          // The six best sellers, ordered and limited in Postgres. listProducts
          // pulls the whole catalog page to slice six here, which costs every
          // row's bytes on every dashboard refresh for six cards' worth of data.
          supabase
            .from("source_products")
            .select(
              "id, title_english, marketplace, sales_count, price_usd_estimated, images"
            )
            .order("sales_count", { ascending: false })
            .limit(6),
          supabase
            .from("notifications")
            .select("id, title, body, type, created_at")
            .order("created_at", { ascending: false })
            .limit(20),
          // What the customer home shelf actually leads with right now.
          fetchPinnedProducts("en"),
        ]);

      if (current !== requestId.current) return;
      setStatusFrom(since);
      setMetrics(kpiRes.metrics);
      const failed = [
        kpiRes.ok ? null : `admin_kpis: ${kpiRes.error}`,
        dailyRes.ok ? null : `admin_revenue_daily: ${dailyRes.error}`,
        statusRes.ok ? null : `admin_order_status_counts: ${statusRes.error}`,
        mpRes.ok ? null : `admin_revenue_by_marketplace: ${mpRes.error}`,
      ].filter(Boolean);

      setDailyRevenue(
        dailyRes.series.map((d) => ({
          date: d.date,
          label: weekdayLabel(d.date),
          amount: d.revenue,
          orders: d.orders,
        }))
      );
      setStatusError(!statusRes.ok);
      setOrderStatusCounts(
        [...statusRes.counts].sort((a, b) => b.count - a.count).map((s) => ({
          ...s,
          color: STATUS_COLORS[s.status] || chartPalette.neutral,
        }))
      );
      setMarketplaceRevenue(
        mpRes.rows.map((r) => ({ ...r, ...marketplaceStyle(r.marketplace) }))
      );
      setRecentOrders((ordersRes.orders as RecentOrder[]) || []);
      // The orders table has its own empty-state ("No orders yet"), so a failed
      // read must be flagged separately or a broken query reads as "no sales".
      setRecentOrdersFailed(!ordersRes.ok);
      if (!ordersRes.ok) failed.push(`recent orders: ${ordersRes.error}`);
      setTrendingPins(pinsRes);

      /* Top products — the query already orders by sales_count and stops at
       * six, so nothing is sliced or re-sorted here. */
      if (!productsRes.error && productsRes.data) {
        setTopProducts(
          (
            productsRes.data as {
              id: string;
              title_english: string | null;
              marketplace: string | null;
              sales_count: number | null;
              price_usd_estimated: number | null;
              images: string[] | null;
            }[]
          ).map((p) => ({
            id: p.id,
            title: p.title_english ?? "",
            title_english: p.title_english ?? "",
            marketplace: p.marketplace ?? "",
            sales_count: p.sales_count ?? 0,
            price_usd_estimated: p.price_usd_estimated ?? 0,
            source_images: p.images,
          }))
        );
      } else if (productsRes.error) {
        failed.push(`source_products (top sellers): ${productsRes.error.message}`);
      }

      /* Activity feed from notifications */
      if (!notifRes.error && notifRes.data) {
        setActivities(
          (
            notifRes.data as {
              id: string;
              title: string | null;
              body: string | null;
              type: string | null;
              created_at: string;
            }[]
          ).map((n) => ({
            id: n.id,
            title: n.title || n.body || "System event",
            type: n.type || "system",
            created_at: n.created_at,
          }))
        );
      } else if (notifRes.error) {
        failed.push(`notifications: ${notifRes.error.message}`);
      }

      /* One banner for the whole load, after every part has reported. */
      if (failed.length) setError(failed.join(" | "));
      else autoRetriesRef.current = 0;
    } catch (e: unknown) {
      if (current === requestId.current) setError(adminErrorMessage(e, "Failed to load dashboard"));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
    /* rangeDays (not the object) is the dependency: DATE_RANGES is a module
     * constant, so switching the segmented control re-runs the whole load. */
  }, [rangeDays]);

  useLoaderEffect(() => load(), [load, liveVersion]);

  /* load() used to run only on mount and on a realtime bump, so one 502 or a
   * schema cache that had not caught up with the migration pinned the banner
   * over the dashboard until someone reloaded the tab. Re-run once by itself
   * when the error reads as transient; the Retry button covers everything else.
   * Unmounting (or a manual retry, which nulls the error) clears the timer. */
  useEffect(() => {
    if (!error) return;
    if (autoRetriesRef.current >= 1 || !TRANSIENT_ERROR.test(error)) return;
    autoRetriesRef.current += 1;
    const timer = setTimeout(() => void load(), AUTO_RETRY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [error, load]);

  /* Live ops counters + popular categories (cheap parallel head-counts) */
  useEffect(() => {
    (async () => {
      const [ship, stock, src, notif, cats] = await Promise.all([
        supabase.from("shipments").select("id", { count: "exact", head: true }).eq("status", "in_transit"),
        supabase
          .from("source_products")
          .select("id", { count: "exact", head: true })
          .eq("status", "active")
          .eq("stock_status", "low_stock"),
        supabase.from("sourcing_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
        // Read state is the `read` boolean on the live table; there is no read_at.
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("read", false),
        // One grouped RPC: the categories table stores no product_count, so this
        // used to be one head-count per category — twelve requests on every
        // debounced realtime burst, which showed as a stall on any write.
        supabase.rpc("admin_category_product_counts"),
      ]);
      // Read the fresh count from this response, not from `ops`: setOps above
      // does not update the closed-over state object, so `ops.lowStock` here is
      // still the PREVIOUS render's value. That made the warning panel appear
      // one realtime burst late and disappear as soon as the count dropped to 0.
      const lowStockCount = stock.error ? null : (stock.count ?? 0);
      setOps({
        inTransit: ship.error ? null : (ship.count ?? 0),
        lowStock: lowStockCount,
        pendingSourcing: src.error ? null : (src.count ?? 0),
        unreadNotifications: notif.error ? null : (notif.count ?? 0),
      });
      /* Fetch the actual low-stock products for the warning panel */
      if (lowStockCount !== null && lowStockCount > 0) {
        const lpRes = await supabase
          .from("source_products")
          .select("id, title_english, marketplace, stock_status, images")
          .eq("stock_status", "low_stock")
          .limit(8);
        if (!lpRes.error && lpRes.data) {
          setLowStockProducts(
            (
              lpRes.data as {
                id: string;
                title_english: string | null;
                marketplace: string | null;
                stock_status: string | null;
                images: string[] | null;
              }[]
            ).map((p) => ({
              id: p.id,
              title: p.title_english || "",
              title_english: p.title_english || "",
              marketplace: p.marketplace || "",
              stock_status: p.stock_status || "low_stock",
              source_images: p.images as string[] | null,
            }))
          );
        }
      } else {
        setLowStockProducts([]);
      }
      /* A failed count stays null ("—"), never 0: the dashboard was rebuilt to
        * stop reporting a broken query as an empty metric. */
      if (!cats.error && cats.data) {
        setTopCategories(
          ((cats.data as { id: string; name_en: string; slug: string; image_url: string | null; product_count: number }[]) ?? [])
            .map((c) => ({
              id: c.id,
              name: c.name_en,
              slug: c.slug,
              image_url: c.image_url,
              product_count: c.product_count,
            }))
            .sort((a, b) => (b.product_count ?? -1) - (a.product_count ?? -1))
            .slice(0, 8)
        );
      }
    })();
  }, [liveVersion]);

  return (
    <div className="space-y-5">
      {/* ─── Header ─────────────────────────────────────────── */}
      <PageHeader
        title="Dashboard"

        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* The window every range-filtered chart below obeys. "All" is the
                rollup RPCs' full 365-day window — see DATE_RANGES. */}
            <div className="admin-segment" role="group" aria-label="Date range">
              {DATE_RANGES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => setRangeKey(r.key)}
                  aria-pressed={rangeKey === r.key}
                  data-active={rangeKey === r.key}
                  className={cn(
                    "admin-segment-item px-2.5",
                    rangeKey === r.key
                      ? "bg-brand-500 text-white shadow-none"
                      : "hover:text-[var(--admin-text)]"
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => void load()}
              disabled={loading}
              className="admin-btn-outline h-9 w-9 px-0"
              aria-label="Refresh dashboard"
              title="Refresh every panel"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            </button>
            <button
              onClick={exportRecentOrdersCsv}
              aria-label="Export recent orders"
              disabled={recentOrders.length === 0}
              className="admin-btn-outline h-9 px-3 text-[12.5px] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>
            <Link href="/admin/orders?new=1" className="admin-btn-primary h-9 px-3.5 text-[12.5px]">
              <Plus size={16} /> New order
            </Link>
          </div>
        }
      />

      {/* ─── Error banner ───────────────────────────────────── */}
      <AnimatePresence>
        {error ? (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-[13px] text-rose-700 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1 leading-relaxed">
              Some panels could not refresh. {error}
            </span>
            {/* The banner has to be actionable from where it sits. It used to be
                a dead end: staff could read the failure but nothing on the page
                re-ran those queries short of reloading the tab. */}
            <button
              onClick={() => void load()}
              disabled={loading}
              className="ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 px-2.5 text-[11.5px] font-semibold transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/30 dark:hover:bg-rose-500/15"
              title="Re-run the failed queries"
            >
              <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
              Retry
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <section className="admin-card desk-totals" aria-label="Business totals">
        {[
          { name: "Total revenue", value: metric("revenue_all_time", true), hint: metric("revenue_today", true) + " today", delta: deltaOf("revenue_30d"), icon: DollarSign, url: "/admin/orders" },
          { name: "Total orders", value: metric("orders_total"), hint: metric("orders_today") + " today", delta: deltaOf("orders_30d"), icon: ShoppingCart, url: "/admin/orders" },
          { name: "Customers", value: metric("customers_total"), hint: "Customer directory", delta: deltaOf("customers_total"), icon: Users, url: "/admin/customers" },
          { name: "Active shipments", value: metric("shipments_active"), hint: ops.inTransit == null ? "Track shipments" : ops.inTransit + " in transit", delta: null, icon: Ship, url: "/admin/shipments" },
        ].map(({name, value, hint, icon: Icon, url, delta}) =>
          <Link href={url} key={name}>
            <div><Icon size={16}/>{name}</div>
            <strong>{value}</strong>
            <div className="desk-sub">{delta != null && <span className={delta < 0 ? "loss" : "gain"}>{delta > 0 ? "+" : ""}{delta.toFixed(1)}% · 30d</span>} {hint}</div>
          </Link>)}
      </section>

      <div className="desk-split">
        <PerformancePlot key={rangeKey} data={dailyRevenue} loading={loading} href={revenueHref} download={exportRevenueCsv} />
        <section className="admin-card stage-card">
          <header><h2>Order status</h2>
            <button className="admin-icon-btn" onClick={exportStatusCsv} disabled={loading || orderStatusCounts.length === 0}
              aria-label="Download order status" title="Download order status"><Download size={16}/></button>
          </header>
          {statusError ? <p className="m-auto p-5 text-sm">Order counts unavailable</p> : <OrderStatusDonut data={orderStatusCounts} href={statusHref}/>}
          <footer><span>Average order · 30d</span><b>{metric("aov_30d", true)}</b></footer>
        </section>
      </div>

      <nav className="admin-card worklist" aria-label="Operations">
        <Link href="/admin/queue"><Layers size={16}/> Work queue <ArrowUpRight size={15}/></Link>
        {[
          { label: "Pending sourcing", count: ops.pendingSourcing, url: "/admin/sourcing?status=pending", icon: Clock3 },
          { label: "Low stock", count: ops.lowStock, url: "/admin/products?stock=low_stock", icon: Package },
          { label: "Unread alerts", count: ops.unreadNotifications, url: "/admin/notifications", icon: Activity },
        ].map(({label, count, url, icon: Icon}) => <Link key={label} href={url}><Icon size={16}/>{label}<b>{count ?? "—"}</b></Link>)}
      </nav>

      {/* ─── Low Stock Warnings ───────────────────────────────── */}
      {ops.lowStock! > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          <SectionCard
            title="Low Stock Warnings"
            subtitle={`${ops.lowStock} product${ops.lowStock === 1 ? '' : 's'} below healthy levels — needs reorder attention`}
            actions={
              <a
                href="/admin/products?stock=low_stock"
                className="admin-btn-ghost h-7 px-2 text-xs"
              >
                View all low stock
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </a>
            }
          >
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-12 animate-pulse rounded-xl bg-amber-50" />
                ))}
              </div>
            ) : lowStockProducts.length > 0 ? (
              <div className="space-y-2">
                {lowStockProducts.map((p, i) => (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.05 * i }}
                    className="flex items-center gap-3 rounded-xl border border-amber-200/60 bg-amber-50/50 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10"
                  >
                    {p.source_images?.[0] ? (

                      <img
                        src={p.source_images[0]}
                        alt={p.title_english || p.title}
                        className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-dark-900/[0.06]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 ring-1 ring-amber-200">
                        <Package className="h-5 w-5 text-amber-500" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-dark-900 truncate">
                        {p.title_english || p.title || "Untitled"}
                      </p>
                      <p className="text-[11px] text-dark-900/50">
                        {p.marketplace || "Unknown marketplace"}
                      </p>
                    </div>
                    <StatusBadge status="low_stock" />
                    <a
                      href="/admin/products"
                      className="shrink-0 text-xs font-medium text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
                    >
                      Restock →
                    </a>
                  </motion.div>
                ))}
              </div>
            ) : (
              <p className="text-center text-sm text-dark-900/40 py-8">
                Loading low stock products…
              </p>
            )}
          </SectionCard>
        </motion.div>
      )}

      {/* ─── Recent Orders Table ────────────────────────────── */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.25 }}
      >
      <SectionCard
        title="Recent Orders"
        actions={
          <div className="flex items-center gap-1.5">
            <button
              onClick={exportRecentOrdersCsv}
              aria-label="Export recent orders"
              disabled={loading || recentOrders.length === 0}
              className="admin-btn-outline h-7 px-2 text-xs disabled:opacity-50"
              title="Download these orders as CSV"
            >
              <Download className="h-3 w-3" />
              CSV
            </button>
            <Link
              href="/admin/orders"
              className="admin-btn-ghost h-7 px-2 text-xs"
            >
              View all
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
        bodyClassName="p-0"
      >
        <div className="overflow-x-auto">
          <table data-mobile-rows className="admin-table w-full">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th className="hidden md:table-cell">City</th>
                <th>Total</th>
                <th>Status</th>
                <th className="hidden lg:table-cell">Payment</th>
                <th className="hidden lg:table-cell">Date</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-900/[0.04]">
              {loading
                ? Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 8 }).map((_, j) => (
                        <td key={j} className="px-5 py-3">
                          <div className="h-4 animate-pulse rounded bg-dark-50" />
                        </td>
                      ))}
                    </tr>
                  ))
                : recentOrders.map((o, idx) => (
                    <motion.tr
                      key={o.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: idx * 0.03 }}
                      className="hover:bg-[var(--admin-hover)] transition-colors"
                    >
                      <td data-label="Order" className="px-5 py-3 font-medium text-dark-900">
                        {o.order_number || o.id.slice(0, 8)}
                      </td>
                      <td data-label="Customer" className="px-5 py-3 text-dark-900/70">
                        {o.customer_name || "Guest"}
                      </td>
                      <td data-label="City" className="px-5 py-3 text-dark-900/50 hidden md:table-cell">
                        {o.city || "—"}
                      </td>
                      <td data-label="Total" className="px-5 py-3 font-semibold text-dark-900">
                        ${(o.total || 0).toLocaleString()}
                      </td>
                      <td data-label="Status" className="px-5 py-3">
                        <StatusBadge status={o.status} />
                      </td>
                      <td data-label="Payment" className="px-5 py-3 hidden lg:table-cell">
                        <StatusBadge status={o.payment_status || "pending"} />
                      </td>
                      <td data-label="Date" className="px-5 py-3 text-xs text-dark-900/40 hidden lg:table-cell">
                        {o.created_at
                          ? new Date(o.created_at).toLocaleDateString("en-GB", {
                              day: "numeric",
                              month: "short",
                            })
                          : "—"}
                      </td>
                      <td data-label="Actions" className="px-5 py-3 text-right">
                        <Link
                          href={`/admin/orders?open=${encodeURIComponent(o.id)}`}
                          className="admin-btn-ghost h-7 px-2 text-xs"
                          title={`Open order ${o.order_number || o.id} in Orders`}
                        >
                          View
                          <ChevronRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </motion.tr>
                  ))}
            </tbody>
          </table>
        </div>
        {!loading && recentOrdersFailed && (
          <p className="text-center text-sm text-error py-8">
            The recent orders could not be read — this is not &ldquo;no sales yet&rdquo;. Check your connection, then refresh.
          </p>
        )}
        {!loading && !recentOrdersFailed && recentOrders.length === 0 && (
          <p className="text-center text-sm text-dark-900/40 py-8">
            No orders yet
          </p>
        )}
      </SectionCard>
      </motion.div>

      {/* ─── Popular Categories ─────────────────────────────── */}
      {topCategories.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.28 }}
        >
          <SectionCard
            title="Popular Categories"
            subtitle="Live catalog breadth — each badge counts this category's products in the catalog right now (— when the count could not be read)"
            actions={
              <a href="/admin/products" className="admin-btn-ghost h-7 px-2 text-xs">
                All products
                <ChevronRight className="h-3.5 w-3.5" />
              </a>
            }
          >
            <div className="scrollbar-slim -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
              {topCategories.map((c, i) => (
                <motion.div
                  key={c.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3 + i * 0.04 }}
                  className="group w-36 shrink-0"
                >
                  <div className="relative h-24 overflow-hidden rounded-2xl bg-gradient-to-br from-brand-50 to-warm-100 ring-1 ring-dark-900/[0.04]">
                    {c.image_url ? (

                      <img
                        src={c.image_url}
                        alt={c.name}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Layers className="h-7 w-7 text-brand-500/40" />
                      </div>
                    )}
                    <span
                      className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-dark-900 shadow-sm"
                      title={
                        c.product_count === null
                          ? "Product count not readable — the counting query failed"
                          : "Products linked to this category via source_products.category_id"
                      }
                    >
                      {c.product_count ?? "—"}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-xs font-semibold capitalize text-dark-900">
                    {c.name}
                  </p>
                </motion.div>
              ))}
            </div>
          </SectionCard>
        </motion.div>
      )}

      {/* ─── Bottom row: Top Products + Marketplace + Activity */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Top Selling Products */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
        >
        <SectionCard
          title="Trending Shelf"
          subtitle={
            trendingPins.length > 0
              ? "The staff picks that lead the customer home shelf, in the order they render"
              : "No staff pins — the customer home falls back to marketplace best sellers"
          }
          actions={
            <Link
              href="/admin/trending"
              className="admin-btn-ghost h-7 px-2 text-xs"
              title="Open the Trending manager"
            >
              Manage
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded-xl bg-dark-50" />
              ))}
            </div>
          ) : trendingPins.length > 0 ? (
            <div className="space-y-2">
              {trendingPins.slice(0, 6).map((p, i) => {
                const price =
                  p.priceUsd !== null
                    ? `$${p.priceUsd.toFixed(2)}`
                    : p.priceCnyMin !== null
                      ? `¥${p.priceCnyMin.toFixed(0)} CNY`
                      : "No price";
                return (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.35 + i * 0.04 }}
                    className="flex items-center gap-3 rounded-xl p-2.5 transition-colors hover:bg-[var(--admin-hover)]"
                  >
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-brand-500 text-[10px] font-bold text-white"
                      title={`Shelf position ${p.curation.rank ?? i + 1}`}
                    >
                      {p.curation.rank ?? i + 1}
                    </span>
                    {p.primaryImage ? (

                      <img
                        src={p.primaryImage}
                        alt={p.title}
                        className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-dark-900/[0.06]"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 ring-1 ring-dark-900/[0.06]">
                        <Boxes className="h-4 w-4 text-brand-500/60" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-dark-900">
                        {p.title || "Untitled"}
                      </p>
                      <p className="text-[11px] text-dark-900/40">
                        {p.marketplace || "unknown"} · {price}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-600">
                      Staff pick
                    </span>
                  </motion.div>
                );
              })}
              <p className="pt-1 text-[11px] leading-relaxed text-dark-900/45">
                {trendingPins.length > 6 && `${trendingPins.length - 6} more pin(s) below the six shown. `}
                A pin is a human choice, not customer demand — it renders on the home page as
                “Selected for you”.
              </p>
            </div>
          ) : topProducts.length > 0 ? (
            <div className="space-y-2">
              <p className="rounded-xl bg-warning/5 px-3 py-2 text-[11px] leading-relaxed text-warning">
                Nothing is pinned, so the home shelf is serving the list below: ordered by{" "}
                <span className="font-semibold">sales_count</span>, a number copied from the Chinese
                marketplace that means “sold on 1688/Taobao” — not ChinaSuuq engagement. Pin products to
                take that shelf back.
              </p>
              {topProducts.map((p, i) => {
                const img = p.source_images?.[0];
                return (
                <motion.div
                  key={p.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.35 + i * 0.04 }}
                  className="flex items-center gap-3 rounded-xl p-2.5 hover:bg-[var(--admin-hover)] transition-colors"
                >
                  <span className="w-4 shrink-0 text-center text-[10px] font-bold text-dark-900/35">
                    {i + 1}
                  </span>
                  {img ? (

                    <img
                      src={img}
                      alt={p.title_english || p.title}
                      className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-dark-900/[0.06]"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 ring-1 ring-dark-900/[0.06]">
                      <Boxes className="h-4 w-4 text-brand-500/60" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-dark-900 truncate">
                      {p.title_english || p.title || "Untitled"}
                    </p>
                    <p className="text-[11px] text-dark-900/40">
                      {p.marketplace} · ${(p.price_usd_estimated || 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-dark-900">
                      {p.sales_count || 0}
                    </p>
                    <p className="text-[10px] text-dark-900/40">sold on mp</p>
                  </div>
                </motion.div>
                );
              })}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-dark-900/40">
              No products could be read — this is a failed or empty catalog read, not an empty shelf.
            </p>
          )}
        </SectionCard>
        </motion.div>

        {/* Marketplace Revenue Breakdown */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
        >
        <SectionCard
          title="Revenue by Marketplace"
          subtitle={`Actual purchase source — ${activeRange.caption}`}
          actions={
            <Link
              href="/admin/orders"
              className="admin-btn-ghost h-7 px-2 text-xs"
              title="Open the orders behind these bars"
            >
              View
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {loading ? (
            <div className="space-y-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-xl bg-dark-50" />
              ))}
            </div>
          ) : marketplaceRevenue.length > 0 ? (
            <>
              <MarketplaceBreakdown data={marketplaceRevenue} />
              {marketplaceRevenue.every((m) => m.marketplace === "Unattributed") && (
                <p className="mt-4 rounded-xl bg-dark-50 px-3 py-2 text-[11px] leading-relaxed text-dark-900/50">
                  These orders predate per-line provenance, so the app they were
                  bought in was never recorded. Orders placed from the updated
                  mobile app attribute each line to its marketplace.
                </p>
              )}
            </>
          ) : (
            <p className="text-center text-sm text-dark-900/40 py-8">
              No orders in {activeRange.caption}
            </p>
          )}
        </SectionCard>
        </motion.div>

        {/* Live Activity Feed */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
        >
        <SectionCard
          title="Activity Feed"
          actions={
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              LIVE
            </span>
          }
        >
          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-xl bg-dark-50" />
              ))}
            </div>
          ) : (
            <ActivityFeed events={activities} />
          )}
        </SectionCard>
        </motion.div>
      </div>
    </div>
  );
}
