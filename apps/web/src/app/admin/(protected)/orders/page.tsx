"use client";

import { usePanelFocus } from "@/components/admin/usePanelFocus";

import { Suspense, useState, useMemo, useCallback, useRef } from "react";
import { CustomerTracking } from "@/components/admin/CustomerTracking";
import { OrderEditor } from "@/components/admin/OrderEditor";
import { updateOrderBatch } from "@/lib/admin/mutations";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DataTable, Column } from "@/components/admin/DataTable";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { PageHeader, StatCard, PageGrid, SearchInput, FilterChips, TableShell, SkeletonTable, EMPTY_IMAGES } from "@/components/admin/ui";
import { TableControls } from "@/components/admin/TableControls";
import { useUrlFilters, useDebouncedFilterValue } from "@/components/admin/useUrlFilters";
import { useTablePrefs } from "@/components/admin/useTablePrefs";
import Customer360Drawer from "@/components/admin/Customer360Drawer";
import { useLiveVersion } from "@/lib/admin/live-store";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Pencil, X, Package, CreditCard, MapPin, Clock3, Loader2,
  CheckSquare, Square, Printer, Truck, User, Phone, CalendarDays,
  RefreshCw, Check, ArrowRight, Download, RotateCcw, Link2, ChevronLeft, ChevronRight, ClipboardList, CircleAlert
} from "lucide-react";
import { cn, formatUSD, formatDateTime } from "@/lib/utils";
import {
  listOrders,
  updateOrder,
  getOrderItems,
  type AdminOrderRow,
  type AdminOrderItem,
} from "@/lib/admin/supabase-data";
import { PartialJoinNotice } from "@/components/admin/PartialJoinNotice";
import { chartPalette } from "@/lib/admin/theme";
import { ORDERS_CSV_COLUMNS, downloadCsv, stamp, toCsv } from "@/lib/admin/csv";
import OrderProvenance from "@/components/admin/OrderProvenance";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { useToast } from "@/components/admin/Toast";

/* ── Status workflow constants ────────────────────────────────── */

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "purchasing",
  "purchased",
  "in_transit_china",
  "warehouse",
  "inspection",
  "consolidated",
  "shipped",
  "in_transit",
  "arrived_somalia",
  "customs",
  "ready_for_pickup",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;

const STATUSES: string[] = ["all", ...ORDER_STATUSES];

/* Delivery lifecycle only — "cancelled" is terminal and set via bulk actions. */
const STATUS_FLOW: string[] = ORDER_STATUSES.filter((s) => s !== "cancelled");

const STATUS_GROUPS: Record<string, { label: string; statuses: string[] }> = {
  ordering: { label: "Ordering", statuses: ["pending", "confirmed"] },
  processing: { label: "Processing", statuses: ["purchasing", "purchased", "in_transit_china", "warehouse", "inspection", "consolidated"] },
  shipping: { label: "Shipping", statuses: ["shipped", "in_transit", "arrived_somalia", "customs", "ready_for_pickup", "out_for_delivery"] },
  terminal: { label: "Terminal", statuses: ["delivered", "cancelled"] },
};

function getStatusGroup(status: string): string {
  for (const [key, group] of Object.entries(STATUS_GROUPS)) {
    if (group.statuses.includes(status)) return key;
  }
  return "unknown";
}

function getProgressPercent(status: string): number {
  if (status === "cancelled") return 0;
  const idx = STATUS_FLOW.indexOf(status);
  if (idx < 0) return 0;
  return Math.round(((idx + 1) / STATUS_FLOW.length) * 100);
}

/* ── Live-column field readers ──────────────────────────────────
   The orders table stores reference / *_usd / destination_city / delivery_address
   (verified); the admin_orders_view this page reads through may expose the same
   values under legacy names (order_number, total, city…). Read contract-first
   with a view fallback so rows render under either shape. Fields that exist in
   NEITHER shape (recipient_name, phone, shipping_cost) fall back to a real
   sibling column instead of a dead one. */
type OrderShape = AdminOrderRow & {
  /** base-table aliases the view does not expose */
  total_usd?: number | null;
  subtotal_usd?: number | null;
  service_fee_usd?: number | null;
  balance_due_usd?: number | null;
  destination_city?: string | null;
};

const orderRef = (o: OrderShape | null) =>
  o?.reference || o?.order_number || (o?.id ? String(o.id).slice(0, 8) : "—");
const orderTotal = (o: OrderShape | null) => Number(o?.total_usd ?? o?.total ?? 0) || 0;
const orderSubtotal = (o: OrderShape | null) => Number(o?.subtotal_usd ?? o?.subtotal ?? 0) || 0;
const orderServiceFee = (o: OrderShape | null) => Number(o?.service_fee_usd ?? o?.service_fee ?? 0) || 0;
const orderBalanceDue = (o: OrderShape | null) => Number(o?.balance_due_usd ?? o?.balance_due ?? 0) || 0;
const orderCity = (o: OrderShape | null) => o?.destination_city || o?.city || "—";
const orderPhone = (o: OrderShape | null) => o?.customer_phone || o?.phone || "";

/* ── Component ────────────────────────────────────────────────── */

/**
 * Filters live in the query string, not in component state, so a filtered view
 * can be reloaded, bookmarked or pasted to a colleague. Keys and their defaults:
 * module scope keeps the object identity stable for the hook.
 *   status  order status chip        q  free-text search (server-side ilike)
 *   app     marketplace within this batch  from/to  UTC created-at window
 *   payment order payment state      batch  one-based server window
 */
const FILTER_DEFAULTS = { status: "all", q: "", app: "", from: "", to: "", payment: "", batch: "1" };
const PAYMENT_STATES = ["pending", "confirmed", "failed", "refunded"];
const BATCH_SIZE = 250;
const QUICK_VIEWS = [
  { label: "All stages", status: "all", payment: "", icon: ClipboardList },
  { label: "Awaiting review", status: "pending", payment: "", icon: Clock3 },
  { label: "Failed payments", status: "all", payment: "failed", icon: CircleAlert },
  { label: "Ready for pickup", status: "ready_for_pickup", payment: "", icon: Package },
  { label: "Out for delivery", status: "out_for_delivery", payment: "", icon: Truck },
];

// Resolve at click time so bookmarks preserve the exact UTC days a colleague saw.
function calendarWindow(days: number) {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  now.setUTCDate(now.getUTCDate() - days + 1);
  return { from: now.toISOString().slice(0, 10), to };
}

const ORDER_COLUMNS: { key: string; label: string }[] = [
  { key: "reference", label: "Order" },
  { key: "customer_name", label: "Customer" },
  { key: "apps", label: "Bought in" },
  { key: "shipping_method", label: "Mode" },
  { key: "total_usd", label: "Total" },
  { key: "status", label: "Status" },
  { key: "payment_status", label: "Payment" },
  { key: "created_at", label: "Created" },
];

/** Key by order and saved stage so a draft cannot follow the next order. */
function StageControls({ order, saving, onSave, onCancel }: {
  order: OrderShape;
  saving: boolean;
  onSave: (id: string, stage: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(order.status);
  const changed = draft !== order.status;
  const index = STATUS_FLOW.indexOf(order.status);
  const next = index >= 0 ? STATUS_FLOW[index + 1] : undefined;
  const label = (value: string) => value.replaceAll("_", " ").replace(/^./, ch => ch.toUpperCase());
  return (
    <div className="grid gap-3">
      <label className="block text-sm font-semibold">Change stage
        <select className="admin-input mt-2" value={draft} disabled={saving} onChange={e => setDraft(e.target.value)}>
          {index < 0 && <option value={order.status}>{label(order.status)}</option>}
          {STATUS_FLOW.map(stage => <option key={stage} value={stage}>{label(stage)}</option>)}
        </select>
      </label>
      <div aria-live="polite">
        {changed && <p className="mb-2 text-xs font-semibold text-[var(--action)]">Unsaved preview</p>}
        <CustomerTracking status={draft} payment={order.payment_status} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {changed ? (
          <>
            <button className="admin-btn-primary" disabled={saving} onClick={() => onSave(order.id, draft)}>
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Save stage
            </button>
            <button className="admin-btn-outline" disabled={saving} onClick={() => setDraft(order.status)}>Discard</button>
          </>
        ) : (
          <>
            {next && <button className="admin-btn-primary" disabled={saving} onClick={() => onSave(order.id, next)}>
              Advance to {label(next)}
              {saving ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
            </button>}
            {!["cancelled", "delivered"].includes(order.status) &&
              <button disabled={saving} className="admin-btn-outline text-rose-700 dark:text-rose-300" onClick={onCancel}>Cancel order</button>}
          </>
        )}
      </div>
    </div>
  );
}

export default function OrdersPage() {
  // useSearchParams() inside a statically prerendered page must sit under a
  // Suspense boundary, otherwise `next export` bails the whole route to CSR.
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-dark-900/[0.06] bg-white shadow-sm">
          <SkeletonTable />
        </div>
      }
    >
      <OrdersPageContent />
    </Suspense>
  );
}

function OrdersPageContent() {
  const { success, error: toastError } = useToast();

  const { values, set, setMany, reset, isFiltered } = useUrlFilters(FILTER_DEFAULTS);
  // Filters sent to the server change the result set and must restart paging.
  const changeFilters = useCallback((patch: Record<string, string>) =>
    setMany({ ...patch, batch: null }), [setMany]);
  const tablePrefs = useTablePrefs("orders");
  // Orders list only needs order writes; payments and notifications used to
  // re-pull this whole table on every burst.
  const liveVersion = useLiveVersion(["orders"]);

  const [orders, setOrders] = useState<OrderShape[]>([]);
  const [total, setTotal] = useState(0);
  // Warnings from decorative joins that only partly resolved (see `load`).
  const [joinNotices, setJoinNotices] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<OrderShape | null>(null);
  const detailRef = usePanelFocus<HTMLDivElement>(!!selected, () => setSelected(null));
  const [customer360, setCustomer360] = useState<{ id: string; name?: string } | null>(null);
  const [editor, setEditor] = useState<"new" | OrderShape | null>(null);
  const [cancelOrder, setCancelOrder] = useState<OrderShape | null>(null);
  const [saving, setSaving] = useState(false);
  const statusFilter = values.status;
  const appFilter = values.app;
  const paymentFilter = values.payment;
  const batch = /^[1-9]\d*$/.test(values.batch) && Number.isSafeInteger(Number(values.batch) * BATCH_SIZE)
    ? Number(values.batch) : 1;
  const offset = (batch - 1) * BATCH_SIZE;

  // Bulk
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkTargetStatus, setBulkTargetStatus] = useState("confirmed");

  // Date range (from the URL)
  const dateFrom = values.from;
  const since = dateFrom.includes("T") ? Date.parse(dateFrom) : NaN;
  const dateTo = values.to;

  // The search box is drafted locally and committed to the URL debounced, so
  // typing does not push one history entry per keystroke.
  const commitSearch = useCallback((v: string) => changeFilters({ q: v }), [changeFilters]);
  const [search, setSearch] = useDebouncedFilterValue(values.q, commitSearch);

  // Bulk confirm
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);

  const committedSearch = values.q;
  const searchPending = search.trim() !== committedSearch;
  const viewKey = JSON.stringify(values);
  const [selectionView, setSelectionView] = useState(viewKey);
  // A batch or filter change must never restore a previous bulk selection.
  if (selectionView !== viewKey) {
    setSelectionView(viewKey);
    setSelectedIds(new Set());
    setBulkStatusOpen(false);
    setBulkConfirmOpen(false);
  }

  async function copyView() {
    const url = new URL(pathname, window.location.origin);
    for (const [key, fallback] of Object.entries(FILTER_DEFAULTS)) {
      if (values[key] !== fallback) url.searchParams.set(key, values[key]);
    }
    try {
      await navigator.clipboard.writeText(url.href);
      success("Order view link copied");
    } catch {
      toastError("Copy the URL from your browser to share this view.");
    }
  }

  const latestRequest = useRef(0);
  const load = useCallback(async (status?: string, q?: string) => {
    const request = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      if (paymentFilter && !PAYMENT_STATES.includes(paymentFilter)) {
        setError("Unknown payment filter. Choose a payment status or reset the filters.");
        return;
      }
      if (dateFrom && dateTo && dateFrom.slice(0, 10) > dateTo) {
        setError("The start date must be on or before the end date.");
        return;
      }
      const res = await listOrders({
        status: status === "all" ? undefined : status, payment_status: paymentFilter || undefined,
        search: q, from: dateFrom, to: dateTo, page: batch - 1, pageSize: BATCH_SIZE,
      });
      if (request !== latestRequest.current) return;
      if (res.ok) {
        setOrders(res.orders);
        setTotal(res.total ?? res.orders.length);
        // A blank Customer or "Bought in" cell can mean "not recorded" or "the
        // enrichment query failed"; listOrders now tells us which, and it is shown
        // instead of silently rendering Guest / no chips for a whole page.
        setJoinNotices(res.notices ?? []);
      } else {
        setError(res.error || "Failed to load orders");
        setJoinNotices([]);
      }
    } catch {
      if (request === latestRequest.current) setError("Could not load orders. Please retry.");
    } finally {
      // In `finally`, like every sibling page (payments, quotes, shipments):
      // `listOrders` swallows today, but the day anything in the block above
      // throws, the spinner on the admin's order list never stops and the
      // screen shows nothing but a wheel they cannot escape.
      if (request === latestRequest.current) setLoading(false);
    }
  }, [dateFrom, dateTo, paymentFilter, batch]);

  // liveVersion re-reads the list when realtime confirms a write elsewhere.
  useLoaderEffect(
    () => load(statusFilter, committedSearch),
    [statusFilter, committedSearch, load, liveVersion]
  );

  // Links from shipments and payments may refer to an order outside the current page.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const handledOpen = useRef<string | null>(null);
  useLoaderEffect(async ({ cancelled }) => {
    if (searchParams.get("new") === "1") {
      setEditor("new");
      const qs = new URLSearchParams(searchParams.toString());
      qs.delete("new");
      router.replace(pathname + (qs.size ? "?" + qs : ""), { scroll: false });
      return;
    }
    const openId = searchParams.get("open");
    if (!openId) { handledOpen.current = null; return; }
    if (loading) return;
    if (handledOpen.current === openId) return;
    let match = orders.find(o => o.id === openId);
    if (!match) {
      const result = await listOrders({ id: openId, pageSize: 1 });
      if (cancelled()) return;
      match = result.orders.find(o => o.id === openId);
      if (!match) toastError(result.error || "Order unavailable for this account.");
    }
    if (match) setSelected(match);
    handledOpen.current = openId;
    const qs = new URLSearchParams(searchParams.toString());
    qs.delete("open");
    const next = qs.toString();
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [searchParams, loading, orders, router, pathname, toastError]);

  /* ── Filtered ──────────────────────────────────────────────── */

  const filtered = useMemo(() => {
    let result = orders;
    if (statusFilter !== "all") {
      result = result.filter((o) => o.status === statusFilter);
    }
    if (paymentFilter) {
      result = result.filter(o => o.payment_status === paymentFilter);
    }
    if (appFilter) {
      result = result.filter(
        (o) => Array.isArray(o.apps) && o.apps.some((a: string) => a === appFilter)
      );
    }
    if (Number.isFinite(since)) {
      result = result.filter((o) => o.created_at && Date.parse(o.created_at) >= since);
    } else if (dateFrom) {
      result = result.filter((o) => o.created_at && o.created_at.slice(0, 10) >= dateFrom);
    }
    if (dateTo) {
      result = result.filter((o) => o.created_at && o.created_at.slice(0, 10) <= dateTo);
    }
    return result;
  }, [orders, statusFilter, paymentFilter, appFilter, dateFrom, dateTo, since]);

  /**
   * Apps offered by the "which app" filter, and how many loaded orders contain
   * them. Read straight off the line provenance this page already fetched, so
   * an app only appears when a line really recorded it.
   */
  const appOptions = useMemo(() => {
    const counts = new Map<string, number>();
    orders.forEach((o) => {
      for (const app of (Array.isArray(o.apps) ? o.apps : [])) {
        counts.set(app, (counts.get(app) || 0) + 1);
      }
    });
    if (appFilter && !counts.has(appFilter)) counts.set(appFilter, 0);
    return [...counts.entries()]
      .map(([app, count]) => ({ app, count }))
      .sort((a, b) => b.count - a.count);
  }, [orders, appFilter]);

  /* ── KPIs ──────────────────────────────────────────────────── */

  const kpis = useMemo(() => {
    const total = filtered.length;
    const pending = filtered.filter((o) => o.status === "pending").length;
    const active = filtered.filter((o) => !["delivered", "cancelled"].includes(o.status)).length;
    const delivered = filtered.filter((o) => o.status === "delivered").length;
    const revenue = filtered.filter(o => o.status !== "cancelled").reduce((s, o) => s + orderTotal(o), 0);
    return { total, pending, active, delivered, revenue };
  }, [filtered]);

  /* ── Status update ─────────────────────────────────────────── */

  /**
   * Customer 360 needs the customer's profile id, not the name: admin_orders_view
   * exposes it as profile_id. An order with no linked profile says so instead of
   * matching on a name, which is how two customers called Abdi got mixed.
   */
  const openCustomer = (order: OrderShape) => {
    // user_id is the live FK on orders; admin_orders_view aliases it profile_id.
    const id = order?.profile_id || order?.user_id;
    if (id) setCustomer360({ id, name: order.customer_name || undefined });
    else toastError("This order has no linked customer profile, so there is no account history to open.");
  };

  const setStatus = async (id: string, newStatus: string) => {
    if (saving) return;
    setSaving(true);
    const res = await updateOrder(id, { status: newStatus });
    if (res.ok) {
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: newStatus } : o)));
      setSelected(current => current?.id === id ? { ...current, status: newStatus } : current);
      setCancelOrder(null);
      if (statusFilter !== "all") await load(statusFilter, committedSearch);
      success(`Order status updated to ${newStatus.replace(/_/g, " ")}`);
    } else {
      toastError(res.error || "Failed to update status");
    }
    setSaving(false);
  };

  /* ── Bulk actions ──────────────────────────────────────────── */

  const visibleSelection = filtered.filter((row) => selectedIds.has(row.id)).map((row) => row.id);
  const allVisibleSelected = filtered.length > 0 && filtered.every((o) => selectedIds.has(o.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(filtered.map((o) => o.id)));
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const handleBulkStatusUpdate = async () => {
    if (saving || loading || error || searchPending) return;
    const ids = visibleSelection;
    if (!ids.length) return;
    setSaving(true);
    try {
      const affected = await updateOrderBatch(ids, bulkTargetStatus);
      if (affected !== ids.length) toastError(`Only ${affected} of ${ids.length} orders changed. Review the refreshed list.`);
      else success(`${affected} orders updated to ${bulkTargetStatus.replace(/_/g, " ")}`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Update failed");
    } finally {
      await load(statusFilter, committedSearch);
      setSelectedIds(new Set());
      setBulkStatusOpen(false);
      setBulkConfirmOpen(false);
      setSaving(false);
    }
  };

  /* ── Print Invoice ─────────────────────────────────────────── */

  const printInvoice = async (order: OrderShape) => {
    const w = window.open("", "_blank");
    if (!w) { toastError("Allow pop-ups to open the invoice for printing."); return; }

    // Real per-line provenance from admin_order_items_view, not a single
    // fabricated "target_marketplace × 1" row. If the items view is unavailable
    // or the order predates line capture, we say so explicitly rather than
    // printing a made-up item — the money summary below is still the real one.
    let items: AdminOrderItem[] = [];
    let itemsNote = "";
    try {
      const res = await getOrderItems(order.id);
      if (res.ok) items = res.items;
      else itemsNote = "Itemised lines were unavailable, so this invoice shows the order total only.";
    } catch {
      itemsNote = "Itemised lines were unavailable, so this invoice shows the order total only.";
    }

    const esc = (s: unknown) =>
      String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

    const lineRows = items.length
      ? items
          .map(
            (it) => `
        <tr>
          <td>${esc(it.product_name || "Item")}${it.variant_name ? ` <span style="color:#888;">(${esc(it.variant_name)})</span>` : ""}${it.marketplace_name ? ` <span style="color:#888;">· ${esc(it.marketplace_name)}</span>` : ""}</td>
          <td style="text-align:right;">${Number(it.quantity) || 0}</td>
          <td style="text-align:right;">${formatUSD(Number(it.unit_price) || 0)}</td>
          <td style="text-align:right;">${formatUSD(Number(it.total_price ?? (Number(it.unit_price) || 0) * (Number(it.quantity) || 0)))}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="4" style="text-align:center;color:#888;">${
          itemsNote || "No itemised lines were recorded for this order."
        }</td></tr>`;

    w.document.write(`
      <html><head><title>Invoice ${esc(orderRef(order))}</title>
      <style>
        body { font-family: system-ui, sans-serif; padding: 40px; color: #111; }
        .header { display: flex; justify-content: space-between; border-bottom: 2px solid ${chartPalette.brand}; padding-bottom: 16px; margin-bottom: 24px; }
        .brand { display: flex; align-items: center; gap: 10px; font-weight: 750; font-size: 22px; letter-spacing: -0.8px; }
        .logo { width: 48px; height: 48px; border-radius: 9px; }
        table { width: 100%; border-collapse: collapse; margin: 16px 0; }
        th, td { padding: 8px 12px; border: 1px solid #e5e5e5; text-align: left; font-size: 13px; }
        th { background: #f5f5f5; font-weight: 600; }
        .total { font-size: 18px; font-weight: bold; text-align: right; margin-top: 16px; }
        .footer { margin-top: 32px; font-size: 11px; color: #999; text-align: center; }
        @media print { body { padding: 20px; } }
      </style></head><body>
      <div class="header">
        <div>
          <div class="brand"><img class="logo" src="/icons/chinasuuq-192.png" alt=""><span>China<span style="color:${chartPalette.brand}">Suuq</span></span></div>
          <div style="font-size: 12px; color: #666; margin-top: 4px;">China-to-Somalia Sourcing Platform</div>
        </div>
        <div style="text-align: right;">
          <div style="font-size: 20px; font-weight: bold;">INVOICE</div>
          <div style="font-size: 13px; color: #666;">${esc(orderRef(order))}</div>
          <div style="font-size: 13px; color: #666;">${order.created_at ? new Date(order.created_at).toLocaleDateString() : ""}</div>
        </div>
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 24px;">
        <div>
          <h3 style="font-size: 12px; text-transform: uppercase; color: #999; margin-bottom: 8px;">Bill To</h3>
          <div style="font-size: 14px;">${esc(order.customer_name || "Guest")}</div>
          <div style="font-size: 13px; color: #666;">${esc(orderPhone(order))}</div>
          <div style="font-size: 13px; color: #666;">${esc(orderCity(order))}</div>
        </div>
        <div>
          <h3 style="font-size: 12px; text-transform: uppercase; color: #999; margin-bottom: 8px;">Order Details</h3>
          <div style="font-size: 13px;"><strong>Shipping:</strong> ${esc((order.shipping_method || "").toUpperCase())}</div>
          <div style="font-size: 13px;"><strong>Status:</strong> ${esc((order.status || "").replace(/_/g, " "))}</div>
          <div style="font-size: 13px;"><strong>Payment:</strong> ${esc((order.payment_status || "").replace(/_/g, " "))}</div>
        </div>
      </div>
      <table>
        <tr><th>Item</th><th style="text-align:right;">Qty</th><th style="text-align:right;">Price</th><th style="text-align:right;">Total</th></tr>
        ${lineRows}
      </table>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
        <div></div>
        <div>
          <div style="font-size: 13px;">Subtotal: ${formatUSD(orderSubtotal(order))}</div>
          <div style="font-size: 13px;">Service Fee: ${formatUSD(orderServiceFee(order))}</div>
          <div style="font-size: 13px;">Balance Due: ${formatUSD(orderBalanceDue(order))}</div>
          <div class="total">Total: ${formatUSD(orderTotal(order))}</div>
        </div>
      </div>
      <div class="footer">
        <p>Thank you for your order! &mdash; ChinaSuuq</p>
        <p>Questions? Contact us on WhatsApp</p>
      </div>
      </body></html>
    `);
    w.addEventListener("load", () => w.print(), { once: true });
    w.document.close();
  };

  /* ── Table columns ─────────────────────────────────────────── */

  const columns: Column<OrderShape>[] = [
    {
      key: "selection",
      label: "Select",
      fixed: true,
      sortable: false,
      className: "w-10 !pr-0",
      render: (r) => (
          <button
            aria-label={`Select ${orderRef(r)}`} aria-pressed={selectedIds.has(r.id)}
            onClick={(e) => { e.stopPropagation(); toggleSelect(r.id); }}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[var(--admin-hover)]"
          >
            {selectedIds.has(r.id) ? (
              <CheckSquare className="h-4 w-4 text-brand-500" />
            ) : (
              <Square className="h-4 w-4 text-dark-300 hover:text-dark-500" />
            )}
          </button>
      ),
    },
    {
      key: "reference",
      label: "Order",
      sortable: true,
      sortValue: orderRef,
      render: (r) => <span className="font-semibold text-dark-900">{orderRef(r)}</span>,
    },
    {
      key: "customer_name",
      label: "Customer",
      sortable: true,
      render: (r) => (
        <div>
          {/* Clicking the name opens the customer's whole history with per-line
              provenance, instead of only this one order. */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              openCustomer(r);
            }}
            className="font-medium text-dark-900 underline-offset-2 hover:text-brand-600 hover:underline"
            title="Open customer history"
          >
            {r.customer_name || "Guest"}
          </button>
          <p className="text-xs text-dark-900/45">{orderPhone(r) || orderCity(r)}</p>
        </div>
      ),
    },
    {
      key: "apps",
      label: "Bought in",
      render: (r) => {
        const apps: string[] = Array.isArray(r.apps) ? r.apps : [];
        if (apps.length === 0) {
          return (
            <span
              className="text-xs text-dark-900/35"
              title="No line items were recorded for this order, so its source apps are unknown."
            >
              not recorded
            </span>
          );
        }
        return (
          <div className="flex flex-wrap items-center gap-1">
            {apps.map((app) => (
              <span
                key={app}
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                  app === "unknown"
                    ? "bg-dark-100 text-dark-900/45"
                    : "bg-brand-500/10 text-brand-700"
                )}
                title={
                  app === "unknown"
                    ? "This line predates per-item provenance."
                    : app
                }
              >
                {app === "unknown" ? "?" : app}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      key: "shipping_method",
      label: "Mode",
      sortable: true,
      render: (r) => <StatusBadge status={r.shipping_method} />,
    },
    {
      key: "total_usd",
      sortValue: orderTotal,
      label: "Total",
      sortable: true,
      render: (r) => <span className="font-semibold text-dark-900">{formatUSD(orderTotal(r))}</span>,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (r) => {
        const progress = getProgressPercent(r.status);
        return (
          <div className="space-y-1">
            <StatusBadge status={r.status} />
            {r.status !== "cancelled" && r.status !== "delivered" && (
              <div className="h-1 w-16 rounded-full bg-dark-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "payment_status",
      label: "Payment",
      sortable: true,
      render: (r) => <StatusBadge status={r.payment_status} />,
    },
    {
      key: "created_at",
      label: "Created",
      sortable: true,
      render: (r) => (
        <span className="text-dark-900/50 text-xs">
          {r.created_at
            ? new Date(r.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
            : "—"}
        </span>
      ),
    },
  ];

  const ready = !loading && !error;
  const exportOrders = () => {
    if (!ready || !filtered.length) return;
    if (searchPending) { toastError("Wait for the search to finish before exporting."); return; }
    downloadCsv(`chinasuuq-orders-${stamp()}`, toCsv(ORDERS_CSV_COLUMNS, filtered));
  };

  /* ── Render ────────────────────────────────────────────────── */

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <PageHeader
        title="Orders"
        subtitle="Track purchases, payments and delivery to Somalia."
        actions={
          <>
            <button className="admin-btn-outline px-3 disabled:opacity-50" onClick={copyView}
              disabled={searchPending} title="Copy this view, including any search terms">
              <Link2 size={15} /> Copy view
            </button>
            <button className="admin-btn-outline px-3 disabled:opacity-50"
              disabled={!ready || searchPending || !filtered.length} onClick={exportOrders}>
              <Download size={15} /> Export{ready ? " " + filtered.length : ""}
            </button>
            <button className="admin-btn-primary" onClick={() => setEditor("new")}><Plus size={16}/> New order</button>
          </>
        }
      />

      {/* ── KPIs ──
          These five cards describe the orders matching the filters within the
          currently loaded batch. The lifetime
          numbers with real previous-period deltas come from admin_kpis() and live
          on the dashboard — repeating them here over a filtered page would put two
          different "revenue" figures in front of the operator. */}
      <PageGrid className="sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="In this view" value={ready ? kpis.total : "—"} icon={Package} tone="brand" delay={0} />
        <StatCard label="Pending" value={ready ? kpis.pending : "—"} icon={Clock3} tone="warning" delay={1} />
        <StatCard label="Active" value={ready ? kpis.active : "—"} icon={RefreshCw} tone="info" delay={2} />
        <StatCard label="Delivered" value={ready ? kpis.delivered : "—"} icon={Check} tone="success" delay={3} />
        <StatCard label="Order value" value={ready ? formatUSD(kpis.revenue) : "—"} icon={CreditCard} tone="violet" delay={4} />
      </PageGrid>

      <section className="admin-card" aria-label="Order filters">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-border)] p-3">
          <div role="group" aria-label="Order quick views" className="flex max-w-full min-w-0 items-center gap-1 overflow-x-auto p-1">
            {QUICK_VIEWS.map(({ status, payment, icon: Icon, label }) => (
              <button key={label} aria-pressed={statusFilter === status && paymentFilter === payment}
                onClick={() => changeFilters({ status, payment })}
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-[var(--admin-text-muted)] transition-colors hover:bg-[var(--admin-hover)] aria-pressed:bg-[var(--admin-row-selected)] aria-pressed:text-[var(--action)]">
                <Icon size={15} aria-hidden />{label}
              </button>
            ))}
          </div>
          {isFiltered && (
            <button onClick={() => { reset(); setSearch(""); }} className="admin-btn-ghost px-2">
              <RotateCcw size={14} /> Reset filters
            </button>
          )}
        </div>
        <div className="grid gap-3 p-3 sm:p-4">
          <div className="flex flex-wrap gap-2">
            <SearchInput placeholder="Search orders by reference, customer or phone" value={search}
              onChange={setSearch} className="min-w-0 flex-[2_1_270px]" />
            <select className="admin-input flex-[1_1_172px]" aria-label="Order status" value={statusFilter}
              onChange={(e) => changeFilters({ status: e.target.value })}>
              {STATUSES.map(status => <option key={status} value={status}>
                {status === "all" ? "All stages" : status.replaceAll("_", " ").replace(/^./, ch => ch.toUpperCase())}
              </option>)}
            </select>
            <select className="admin-input flex-[1_1_178px]" aria-label="Order payment status" value={paymentFilter}
              onChange={(e) => changeFilters({ payment: e.target.value })}>
              <option value="">All payments</option>
              {PAYMENT_STATES.map(state => <option key={state} value={state}>Payment {state}</option>)}
            </select>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-[var(--admin-text-muted)]">
            <span className="inline-flex items-center gap-2 font-medium"><CalendarDays size={15} /> Created (UTC)</span>
            <div className="flex min-w-0 items-center gap-1.5">
              <input type="date" aria-label="Created from" value={dateFrom.slice(0, 10)} max={dateTo || undefined}
                className="admin-input h-9 w-auto flex-1 px-2 text-xs" onChange={e => changeFilters({ from: e.target.value })} />
              <span>to</span>
              <input type="date" aria-label="Created to" value={dateTo} min={dateFrom.slice(0, 10) || undefined}
                className="admin-input h-9 w-auto flex-1 px-2 text-xs" onChange={e => changeFilters({ to: e.target.value })} />
            </div>
            {Number.isFinite(since) && (
              <button className="text-xs underline" onClick={() => changeFilters({ from: dateFrom.slice(0, 10) })}
                title="Include the whole start day">
                From {new Date(since).toISOString().slice(11, 16)} UTC
              </button>
            )}
            <div className="admin-segment flex-wrap" role="group" aria-label="Date shortcuts">
              {[1, 7, 30].map(days => (
                <button key={days} onClick={() => changeFilters(calendarWindow(days))} className="hover:bg-[var(--admin-surface)]">
                  {days === 1 ? "Today" : days + " days"}
                </button>
              ))}
            </div>
            {(dateFrom || dateTo) && <button className="inline-flex min-h-9 items-center gap-1 text-[var(--action)]"
              onClick={() => changeFilters({ from: "", to: "" })}><X size={14}/> Clear dates</button>}
          </div>
          {ready && appOptions.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--admin-text-muted)]">Bought in</span>
              <FilterChips<string>
                className="min-w-0 [&_button]:max-w-full [&_button]:break-all"
                options={[
                  { value: "", label: "Any app", count: orders.length },
                  ...appOptions.map(({ app, count }) => ({ value: app, label: app === "unknown" ? "not recorded" : app, count })),
                ]}
                value={appFilter}
                onChange={(v) => set("app", v)}
              />
            </div>
          )}
        </div>
        {ready && (batch > 1 || total > orders.length) && (
          <nav aria-label="Order batches" className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--admin-border)] p-3 text-xs text-[var(--admin-text-muted)]">
            <div aria-live="polite">
              <strong className="text-[var(--admin-text)]">
                {orders.length ? `Orders ${offset + 1}–${offset + orders.length} of ${total.toLocaleString()}` : "No orders left in this batch"}
              </strong>
              <p>Totals, app filters, selections and exports apply to this batch.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {batch > 2 && <button className="admin-btn-ghost px-2" onClick={() => set("batch", null)}>Newest</button>}
              <button className="admin-btn-outline h-9 px-2 disabled:opacity-40" disabled={batch === 1}
                onClick={() => set("batch", String(batch - 1))}><ChevronLeft size={15} /> Newer orders</button>
              <button className="admin-btn-outline h-9 px-2 disabled:opacity-40" disabled={offset + orders.length >= total}
                onClick={() => set("batch", String(batch + 1))}>Older orders <ChevronRight size={15} /></button>
            </div>
          </nav>
        )}
      </section>

      {/* ── Bulk Actions ── */}
      <AnimatePresence>
        {visibleSelection.length > 0 && ready && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3"
          >
            <CheckSquare className="h-5 w-5 text-brand-500" />
            <span className="text-sm font-semibold text-brand-700">{visibleSelection.length} selected</span>
            {/* Bulk status writes hit every selected row, so the set needs a
                visible bound: selecting 200 orders and pressing Update is a
                different action from picking three. */}
            <button
              onClick={toggleSelectAll}
              className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
            >
              {allVisibleSelected ? "Clear selection" : `Select all ${filtered.length}`}
            </button>
            <div className="ml-auto flex items-center gap-2">
              <div className="relative">
                <button
                  disabled={saving || loading || searchPending}
                  onClick={() => setBulkStatusOpen(!bulkStatusOpen)}
                  className="flex items-center gap-1.5 rounded-lg border border-brand-300 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100"
                >
                  Bulk Status Update
                </button>
                {bulkStatusOpen && (
                  <div className="absolute right-0 top-full z-20 mt-1 w-56 rounded-xl border border-dark-100 bg-white py-1 shadow-lg max-h-64 overflow-y-auto">
                    {STATUSES.filter((s) => s !== "all").map((s) => (
                      <button
                        key={s}
                        onClick={() => { setBulkTargetStatus(s); setBulkConfirmOpen(true); setBulkStatusOpen(false); }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-xs text-dark-600 hover:bg-brand-50 hover:text-brand-700"
                      >
                        {s.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                aria-label="Clear selected orders"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg p-1.5 text-dark-400 hover:bg-dark-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Enrichment notice ──
          Shown when the customer-name / marketplace joins only partly resolved,
          so a blank cell is explained as a failed lookup rather than accepted as
          "this order has no customer". */}
      {!loading && !error && joinNotices.length > 0 && (
        <PartialJoinNotice messages={joinNotices} />
      )}

      {/* ── Table ── */}
      <TableShell
        isLoading={loading}
        error={error}
        errorRetry={() => load(statusFilter, committedSearch)}
        hasData={filtered.length > 0}
        filtered={isFiltered}
        emptyImage={EMPTY_IMAGES.orders}
        emptyTitle="No orders yet"
        emptySubtitle="Orders placed by customers will appear here in real time."
      >
        <DataTable
          columns={columns}
          data={filtered}
          onRowClick={setSelected}
          hideSearch
          density={tablePrefs.density}
          hiddenKeys={tablePrefs.hidden}
          exportRows={exportOrders}
          toolbar={<TableControls columns={ORDER_COLUMNS} prefs={tablePrefs} />}
        />
      </TableShell>

      {/* ── Order Detail Drawer ── */}
      <AnimatePresence>
        {selected && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/40"
              onClick={() => setSelected(null)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              ref={detailRef} role="dialog" aria-modal="true" aria-label={`Order ${orderRef(selected)}`}
              className="fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white shadow-2xl"
            >
              {/* Drawer header */}
              <div className="flex items-center justify-between gap-2 border-b border-[var(--admin-border)] px-4 py-4 sm:px-6">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <h2 className="text-lg font-bold text-dark-900">
                    {orderRef(selected)}
                  </h2>
                  <p className="text-xs text-dark-900/40">
                    {selected.created_at ? formatDateTime(selected.created_at) : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button aria-label="Edit delivery" title="Edit delivery" className="admin-icon-btn"
                    onClick={() => { setEditor(selected); setSelected(null); }}><Pencil size={16}/></button>
                  <button
                    onClick={() => printInvoice(selected)}
                    className="rounded-lg p-2 text-dark-400 hover:bg-dark-50 hover:text-brand-500 transition-colors"
                    title="Print Invoice"
                  >
                    <Printer className="h-4 w-4" />
                  </button>
                  <button
                    aria-label="Close order" onClick={() => setSelected(null)}
                    className="rounded-lg p-2 text-dark-900/50 hover:bg-dark-50"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-5 p-4 [overflow-wrap:anywhere] sm:p-6">
                {/* Status badges */}
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <StatusBadge status={selected.payment_status} />
                  <StatusBadge status={selected.shipping_method} />
                </div>

                {/* Progress bar */}
                {selected.status !== "cancelled" && (
                  <div className="rounded-xl bg-dark-50 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-dark-500">Order Progress</span>
                      <span className="text-xs font-bold text-brand-600">{getProgressPercent(selected.status)}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-dark-100 overflow-hidden">
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600"
                        initial={{ width: 0 }}
                        animate={{ width: `${getProgressPercent(selected.status)}%` }}
                        transition={{ duration: 0.6, ease: "easeOut" }}
                      />
                    </div>
                    <p className="mt-2 text-[10px] text-dark-400">
                      {selected.status.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                      {getStatusGroup(selected.status) !== "terminal" && (
                        <>
                          {" → "}
                          {STATUS_FLOW[Math.min(STATUS_FLOW.indexOf(selected.status) + 1, STATUS_FLOW.length - 1)]
                            .replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                        </>
                      )}
                    </p>
                  </div>
                )}

                <StageControls key={selected.id + ":" + selected.status} order={selected} saving={saving}
                  onSave={setStatus} onCancel={() => setCancelOrder(selected)} />

                {/* Customer info */}
                <div className="space-y-3 rounded-2xl bg-dark-50 p-4">
                  <p className="text-xs font-semibold text-dark-900/50 uppercase tracking-wider">Order Details</p>
                  <div className="space-y-3">
                    {[
                      { icon: User, label: "Customer", value: selected.customer_name || "Guest" },
                      { icon: Phone, label: "Phone", value: orderPhone(selected) || "—" },
                      { icon: MapPin, label: "City", value: orderCity(selected) },
                      { icon: CreditCard, label: "Total", value: formatUSD(orderTotal(selected)) },
                      { icon: Truck, label: "Shipping", value: (selected.shipping_method || "—").toUpperCase() },
                      { icon: CalendarDays, label: "Created", value: selected.created_at ? formatDateTime(selected.created_at) : "—" },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600">
                          <item.icon className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-[10px] text-dark-900/40 uppercase tracking-wider">{item.label}</p>
                          <p className="text-sm font-semibold text-dark-900">{item.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Items & source: what was bought, in which app */}
                <OrderProvenance orderId={selected.id} />

                {/* Shipping breakdown */}
                <div className="space-y-3 rounded-2xl bg-white border border-dark-100/50 p-4">
                  <p className="text-xs font-semibold text-dark-900/50 uppercase tracking-wider">Payment Breakdown</p>
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-dark-500">Subtotal</span><span className="font-medium">{formatUSD(orderSubtotal(selected))}</span></div>
                    <div className="flex justify-between"><span className="text-dark-500">Service Fee</span><span className="font-medium">{formatUSD(orderServiceFee(selected))}</span></div>
                    <div className="flex justify-between"><span className="text-dark-500">Balance Due</span><span className="font-medium">{formatUSD(orderBalanceDue(selected))}</span></div>
                    <div className="border-t border-dark-100 pt-2 flex justify-between font-bold text-dark-900">
                      <span>Total</span>
                      <span className="text-brand-600">{formatUSD(orderTotal(selected))}</span>
                    </div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={() => printInvoice(selected)}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-dark-100 bg-white px-4 py-2.5 text-sm font-medium text-dark-600 hover:bg-dark-50 transition-colors"
                  >
                    <Printer className="h-4 w-4" />
                    Print Invoice
                  </button>
                  {orderPhone(selected) && (
                    <a
                      href={`https://wa.me/${orderPhone(selected).replace(/[^0-9]/g, "")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 transition-colors"
                    >
                      <Phone className="h-4 w-4" />
                      WhatsApp
                    </a>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ── Bulk Confirm Dialog ── */}
      <ConfirmDialog
        open={bulkConfirmOpen && visibleSelection.length > 0 && !error}
        title="Bulk Update Status"
        message={`Update ${visibleSelection.length} order(s) to "${bulkTargetStatus.replace(/_/g, " ")}"?`}
        onCancel={() => setBulkConfirmOpen(false)}
        onConfirm={handleBulkStatusUpdate}
        confirmText="Update All"
        loading={saving}
        danger={false}
      />

      {editor && <OrderEditor existing={editor === "new" ? undefined : editor}
        close={() => setEditor(null)}
        saved={ref => {
          success(ref + (editor === "new" ? " created" : " updated"));
          setEditor(null);
          void load(statusFilter, committedSearch);
        }} />}
      <ConfirmDialog open={!!cancelOrder} title="Cancel order?" cancelText="Keep order"
        message={`Cancel ${orderRef(cancelOrder)}? The order stays in your history. Payments are handled separately.`}
        confirmText="Cancel order" onCancel={() => setCancelOrder(null)}
        onConfirm={async () => { if (cancelOrder) await setStatus(cancelOrder.id, "cancelled"); }} loading={saving} danger />

      {/* ── Customer 360 (real order + per-line provenance history) ── */}
      <AnimatePresence>
        {customer360 && (
          <Customer360Drawer
            customerId={customer360.id}
            fallbackName={customer360.name}
            onClose={() => setCustomer360(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
