"use client";

import { usePanelFocus } from "@/components/admin/usePanelFocus";

import { RecordPicker } from "@/components/admin/RecordPicker";
import { mutate } from "@/lib/admin/mutations";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useLiveVersion } from "@/lib/admin/live-store";
import { useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { cn, formatDate } from "@/lib/utils";
import {
  Truck, Loader2, Plane, Ship, Package, MapPin, Plus, Pencil, Trash2,
  Calendar, Clock, Check, AlertTriangle, ArrowRight, Navigation, X, Link2, RefreshCw
} from "lucide-react";
import type { Shipment } from "@/types";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { useToast } from "@/components/admin/Toast";
import FormInput from "@/components/admin/FormInput";
import { PageHeader, StatCard, PageGrid, SectionCard, SearchInput, FilterChips, TableShell, EMPTY_IMAGES, SidePanel } from "@/components/admin/ui";
import { RowCapNotice } from "@/components/admin/RowCapNotice";
import { RowWindowBar } from "@/components/admin/RowWindowBar";
import { useRowWindow } from "@/lib/admin/useRowWindow";
import { PartialJoinNotice } from "@/components/admin/PartialJoinNotice";
import { adminErrorMessage, getOrderRefsByIds, type OrderRefRow } from "@/lib/admin/supabase-data";
import { shipmentOrder } from "./shipmentOrder";
import ShipmentManifestPanel from "./ShipmentManifestPanel";
import { motion, AnimatePresence } from "framer-motion";

/* ── Constants ─────────────────────────────────────────────────── */

const reviewTab = "Review orders";
const overdueTab="Overdue ETA";
const missingTab="Missing ETA";
const unlinkedTab="No direct order";
const statusTabs = ["All", "Preparing", "Loaded", "In Transit", "Arrived", "Customs", "Delivered", reviewTab, overdueTab, missingTab, unlinkedTab] as const;

const statusOptions: Shipment["status"][] = [
  "preparing", "loaded", "in_transit", "arrived", "customs", "delivered",
];

const statusColors: Record<string, string> = {
  preparing: "bg-blue-50 text-blue-700 border-blue-200",
  loaded: "bg-indigo-50 text-indigo-700 border-indigo-200",
  in_transit: "bg-cyan-50 text-cyan-700 border-cyan-200",
  arrived: "bg-green-50 text-green-700 border-green-200",
  customs: "bg-amber-50 text-amber-700 border-amber-200",
  delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

const methodIcons: Record<string, React.ElementType> = {
  air: Plane,
  sea: Ship,
  land: Truck,
};

const methodColors: Record<string, string> = {
  air: "text-blue-500",
  sea: "text-cyan-600",
  land: "text-orange-500",
};

const statusWorkflow = ["preparing", "loaded", "in_transit", "arrived", "customs", "delivered"];
// Compare date-only ETAs with the destination calendar in Somalia; missing or
// invalid dates are never presented as a deadline.
function etaDays(value:string|null|undefined):number|null {
  if(!value || !/^\d{4}-\d{2}-\d{2}/.test(value))return null;
  const day=value.slice(0,10); const date=Date.parse(day);if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day)return null;
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Mogadishu",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const part=(type:string)=>parts.find(p=>p.type===type)?.value||"";
  const today=Date.parse(part("year")+"-"+part("month")+"-"+part("day"));
  return Number.isFinite(today)?Math.round((date-today)/86400000):null;
}
function shipmentNeeds(s:Shipment,tab:string) {
  const days=etaDays(s.estimated_arrival);
  if(tab===overdueTab)return s.status!=="delivered"&&days!==null&&days<0;
  if(tab===missingTab)return s.status!=="delivered"&&days===null;
  if(tab===unlinkedTab)return !s.order_id;
  return false;
}


/* ── Form ──────────────────────────────────────────────────────── */

interface ShipmentForm {
  order_id: string;
  reference: string;
  method: "air" | "sea" | "land";
  origin: string;
  destination: string;
  total_packages: string;
  departure_date: string;
  estimated_arrival: string;
  tracking_number: string;
  carrier: string;
  container_number: string;
  total_weight_kg: string;
  chargeable_weight_kg: string;
  total_cbm: string;
  freight_cost: string;
  notes: string;
}

const emptyForm: ShipmentForm = {
  order_id: "",
  reference: "", method: "air", origin: "", destination: "",
  total_packages: "", departure_date: "", estimated_arrival: "", tracking_number: "",
  carrier: "", container_number: "", total_weight_kg: "", chargeable_weight_kg: "",
  total_cbm: "", freight_cost: "", notes: "",
};

/** Blank numeric box → null ("not measured yet"), never 0 — 0 kg and 0 CBM are
 *  real values that would understate freight, so absence must stay absence. */
const optionalNumber = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
};

/* ── Component ─────────────────────────────────────────────────── */

export default function ShipmentsPage() {
  const { success, error: toastError } = useToast();
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<string>("All");

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ShipmentForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusPending,setStatusPending]=useState<string|null>(null);
  const pendingLock=useRef(false);

  // Delete
  const [deleteTarget, setDeleteTarget] = useState<Shipment | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Detail view
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = shipments.find(row => row.id === selectedId);
  const detailRef = usePanelFocus<HTMLDivElement>(!!selected, () => setSelectedId(null));

  const [orderRefs, setOrderRefs] = useState<Record<string, OrderRefRow>>({});
  const linkedOrder = selected && shipmentOrder(selected, orderRefs);
  const latestFetch = useRef(0);

  // Set when a fetch returned a full 1000-row page — the read cap hides older rows.
  const [rowCapHit, setRowCapHit] = useState(false);

  // A failed lookup must remain distinct from a shipment with no linked order.
  const [refJoinNotice, setRefJoinNotice] = useState<string | null>(null);

  /* ── Fetch ──────────────────────────────────────────────────── */

  const fetchShipments = useCallback(async () => {
    const token = ++latestFetch.current;
    try {
      setError(null);
      setIsLoading(true);
      /* Named projection. `shipments` has 23 columns; this console renders the
       * core route/status fields plus the freight economics a consolidator
       * needs (carrier, container, weights, CBM, cost, notes). The ones left
       * out are the ones nothing here reads: documents (a URL array),
       * created_by, actual_arrival and updated_at. */
      const { data, error: fetchError } = await supabase
        .from("shipments")
        .select("id, reference, method, status, origin, destination, total_packages, departure_date, estimated_arrival, tracking_number, order_id, created_at, carrier, container_number, total_weight_kg, chargeable_weight_kg, total_cbm, freight_cost, notes")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (token !== latestFetch.current) return;
      if (fetchError) throw fetchError;
      const rows = (data as Shipment[]) || [];

      // Resolve order_id → order reference so the link shows a human ref and deep
      // links into the Orders console. Falls back to the base table if the admin
      // view drifted / denies. Non-fatal.
      {
        const ids = [...new Set(rows.map((s) => s.order_id).filter(Boolean) as string[])];
        if (ids.length) {
          // Batched inside the data layer: this join used to put up to 1000
          // order ids in one GET query string (~37 KB request line), the server
          // answered 400, the base-table retry failed on the same oversized URL,
          // and every shipment rendered with no order link at all.
          const { rows: ords, failedBatches, batches } = await getOrderRefsByIds(ids);
          if (token !== latestFetch.current) return;
          setOrderRefs(Object.fromEntries(ords.map(order => [order.id, order])));
          setRefJoinNotice(
            failedBatches
              ? `Order details failed to load for ${failedBatches} of ${batches} groups. Some customer stages and review counts may be incomplete.`
              : null
          );
        } else {
          setOrderRefs({});
          setRefJoinNotice(null);
        }
      }
      setShipments(rows);
      setRowCapHit(rows.length >= 1000);
    } catch (err) {
      if (token === latestFetch.current) setError(adminErrorMessage(err, "Failed to load shipments"));
    } finally {
      if (token === latestFetch.current) setIsLoading(false);
    }
  }, []);

  /* `shipments` is in the realtime publication, so a status change made from the
   * mobile app (or another admin tab) now lands here without a manual reload. */
  const liveVersion = useLiveVersion(["shipments", "orders"]);
  useLoaderEffect(() => fetchShipments(), [fetchShipments, liveVersion]);

  /* ── Filter ─────────────────────────────────────────────────── */

  const filteredShipments = useMemo(() => {
    const query = search.trim().toLowerCase();
    return shipments.filter((shipment) => {
      const order = shipmentOrder(shipment, orderRefs);
      const matchesSearch =
        !query ||
        order?.reference.toLowerCase().includes(query) ||
        shipment.reference.toLowerCase().includes(query) ||
        shipment.tracking_number?.toLowerCase().includes(query) ||
        shipment.origin.toLowerCase().includes(query) ||
        shipment.destination.toLowerCase().includes(query);
      const matchesTab =
        activeTab === "All" ||
        (activeTab === reviewTab && order?.review) || shipmentNeeds(shipment,activeTab) ||
        shipment.status === activeTab.toLowerCase().replace(/\s+/g, "_");
      return matchesSearch && matchesTab;
    });
  }, [shipments, orderRefs, search, activeTab]);

  /* Renders one window of rows; KPIs and the CSV export keep reading the
   * full `filteredShipments` list, so nothing they report changes. */
  const rowWindow = useRowWindow(filteredShipments);

  /* ── KPIs ──────────────────────────────────────────────────── */

  const kpis = useMemo(() => {
    const total = shipments.length;
    const inTransit = shipments.filter((s) => s.status === "in_transit").length;
    const delivered = shipments.filter((s) => s.status === "delivered").length;
    const airCount = shipments.filter((s) => s.method === "air").length;
    const seaCount = shipments.filter((s) => s.method === "sea").length;
    const landCount = shipments.filter((s) => s.method === "land").length;
    const customs = shipments.filter((s) => s.status === "customs").length;

    // Avg transit time estimate
    const upcomingETA = shipments
      .filter((s) => s.status !== "delivered" && etaDays(s.estimated_arrival)!==null && etaDays(s.estimated_arrival)!>=0)
      .sort((a, b) => new Date(a.estimated_arrival).getTime() - new Date(b.estimated_arrival).getTime());

    return { total, inTransit, delivered, airCount, seaCount, landCount, customs, upcomingETA, overdue: shipments.filter(s=>shipmentNeeds(s,overdueTab)).length, missing: shipments.filter(s=>shipmentNeeds(s,missingTab)).length, unlinked: shipments.filter(s=>shipmentNeeds(s,unlinkedTab)).length };
  }, [shipments]);

  /* ── Tab counts ─────────────────────────────────────────────── */

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { All: shipments.length };
    shipments.forEach((s) => {
      const key = s.status.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
      if (shipmentOrder(s, orderRefs)?.review) counts[reviewTab] = (counts[reviewTab] || 0) + 1;
      counts[key] = (counts[key] || 0) + 1;
      for(const tab of [overdueTab,missingTab,unlinkedTab])if(shipmentNeeds(s,tab))counts[tab]=(counts[tab]||0)+1;
    });
    return counts;
  }, [shipments, orderRefs]);

  /* ── Form helpers ───────────────────────────────────────────── */

  const updateField = useCallback((field: keyof ShipmentForm) => (value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  }, []);

  const openCreate = useCallback(() => {
    setEditingId(null);
    setForm(emptyForm);
    setIsModalOpen(true);
  }, []);

  const openEdit = useCallback((shipment: Shipment) => {
    setEditingId(shipment.id);
    setForm({
      order_id: shipment.order_id ?? "",
      reference: shipment.reference,
      method: shipment.method,
      origin: shipment.origin,
      destination: shipment.destination,
      total_packages: shipment.total_packages != null ? String(shipment.total_packages) : "",
      departure_date: shipment.departure_date ? shipment.departure_date.slice(0, 10) : "",
      estimated_arrival: shipment.estimated_arrival ? shipment.estimated_arrival.slice(0, 10) : "",
      tracking_number: shipment.tracking_number ?? "",
      carrier: shipment.carrier ?? "",
      container_number: shipment.container_number ?? "",
      total_weight_kg: shipment.total_weight_kg != null ? String(shipment.total_weight_kg) : "",
      chargeable_weight_kg: shipment.chargeable_weight_kg != null ? String(shipment.chargeable_weight_kg) : "",
      total_cbm: shipment.total_cbm != null ? String(shipment.total_cbm) : "",
      freight_cost: shipment.freight_cost != null ? String(shipment.freight_cost) : "",
      notes: shipment.notes ?? "",
    });
    setIsModalOpen(true);
  }, []);

  /* ── Save ───────────────────────────────────────────────────── */

  const handleSave = useCallback(async () => {
    if (!form.reference.trim() || !form.origin.trim() || !form.destination.trim()) {
      toastError("Reference, origin and destination are required");
      return;
    }
    const sizes = [form.total_packages, form.total_weight_kg, form.chargeable_weight_kg, form.total_cbm, form.freight_cost];
    if (!Number.isSafeInteger(Number(form.total_packages)) ||
        sizes.some((v) => !Number.isFinite(Number(v)) || Number(v) < 0)) {
      return toastError("Enter a whole package count and non-negative weights, volume and freight cost.");
    }
    if (form.departure_date && form.estimated_arrival && form.departure_date > form.estimated_arrival) {
      return toastError("Estimated arrival cannot be before departure.");
    }
    setSaving(true);
    try {
      const payload = {
        order_id: form.order_id || null,
        reference: form.reference.trim(),
        method: form.method,
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        // The live table stores `total_packages` (a count), not a `packages`
        // list, and the column is NOT NULL. A blank box therefore means "not
        // counted yet" and is stored as 0 — sending null failed every create
        // with 23502, which is why a shipment with no package count could
        // never be recorded. The detail row renders 0 as "—" for that reason.
        total_packages: form.total_packages.trim() === ""
          ? 0
          : Math.max(0, Math.floor(Number(form.total_packages) || 0)),
        departure_date: form.departure_date || null,
        estimated_arrival: form.estimated_arrival || null,
        tracking_number: form.tracking_number.trim() || null,
        carrier: form.carrier.trim() || null,
        container_number: form.container_number.trim() || null,
        // `total_weight_kg` is NOT NULL DEFAULT 0, so a blank box is sent as 0
        // (the table's own "not measured" value) rather than null, which the
        // column would reject with 23502. The other three are nullable and keep
        // null — a real 0 CBM / 0 cost is never what a blank box meant.
        total_weight_kg:
          optionalNumber(form.total_weight_kg) ?? 0,
        chargeable_weight_kg: optionalNumber(form.chargeable_weight_kg),
        total_cbm: optionalNumber(form.total_cbm),
        freight_cost: optionalNumber(form.freight_cost),
        notes: form.notes.trim() || null,
      };

      if (editingId) {
        await mutate("shipments", { op: "update", id: editingId, payload });
        success("Shipment updated");
      } else {
        await mutate("shipments", { op: "insert", payload: { ...payload, status: "preparing" } });
        success("Shipment created");
      }
      setIsModalOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      await fetchShipments();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to save shipment"));
    } finally {
      setSaving(false);
    }
  }, [form, editingId, fetchShipments, success, toastError]);

  /* ── Status update ─────────────────────────────────────────── */

  const handleStatusChange = useCallback(async (id: string, newStatus: Shipment["status"]) => {
    if(pendingLock.current)return; pendingLock.current=true;setStatusPending(id);
    try {
      await mutate("shipments", { op: "update", id, payload: { status: newStatus } });
      setShipments((prev) => prev.map((s) => s.id === id ? { ...s, status: newStatus } : s));
      success(`Shipment updated to ${newStatus.replace(/_/g, " ")}. Customer tracking uses the order status.`);
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to update status"));
    } finally { pendingLock.current=false;setStatusPending(null); }
  }, [success, toastError]);

  /* ── Delete ─────────────────────────────────────────────────── */

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await mutate("shipments", { op: "delete", id: deleteTarget.id });
      success("Shipment deleted");
      setDeleteTarget(null);
      setSelectedId(null);
      await fetchShipments();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to delete shipment"));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, fetchShipments, success, toastError]);

  /* ── ETA helpers ────────────────────────────────────────────── */

  const getETAText = (shipment: Shipment) => {
    if (shipment.status === "delivered") return "Delivered";
    const diffDays=etaDays(shipment.estimated_arrival);
    if(diffDays===null)return "—";
    if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`;
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Tomorrow";
    return `${diffDays} days`;
  };

  const getETAColor = (shipment: Shipment) => {
    if (shipment.status === "delivered") return "text-emerald-600";
    const diffDays=etaDays(shipment.estimated_arrival);
    if(diffDays===null)return "text-dark-400";
    if (diffDays < 0) return "text-red-600";
    if (diffDays <= 3) return "text-amber-600";
    return "text-dark-600";
  };

  /* ── Render ─────────────────────────────────────────────────── */

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <PageHeader
        title="Shipments"
        subtitle="Consolidated freight from Guangzhou to Somalia — air & sea"
        actions={
          <> <button onClick={fetchShipments} disabled={isLoading} className="admin-btn-outline"><RefreshCw size={15} className={isLoading?"animate-spin":""}/> Refresh</button>
          <button onClick={openCreate} className="admin-btn-primary">
            <Plus className="h-4 w-4" />
            Create Shipment
          </button></>
        }
      />

      <section className="rounded-2xl border border-[#f5d2b7] bg-gradient-to-br from-[#fff4e8] to-[#fffdfa] p-5 text-[#43281a]" aria-label="Shipment operations">
        <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-[#b74a17]"><Ship size={15}/> FULFILMENT · FREIGHT CONTROL</p>
        <h2 className="mt-2 text-xl font-bold">Keep every shipment moving.</h2>
        <p className="mt-2 text-sm text-[#74513d]">Prioritize missed arrivals, incomplete records, and customer orders needing review. Shipment stages are internal; update the order separately for mobile tracking.</p>
        {!isLoading&&!error&&<div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {[{tab:overdueTab,value:kpis.overdue},{tab:missingTab,value:kpis.missing},{tab:unlinkedTab,value:kpis.unlinked},{tab:reviewTab,value:tabCounts[reviewTab]||0}].map(item=><button key={item.tab} type="button" onClick={()=>setActiveTab(item.tab)} aria-pressed={activeTab===item.tab} className="rounded-xl border border-[#f0d1b7] bg-white/80 p-3 text-left hover:bg-[#fff4e8]"><strong className="block text-lg">{item.value}</strong><span className="flex items-center justify-between gap-1 text-xs font-semibold">{item.tab}<ArrowRight size={12}/></span></button>)}
        </div>}
        <Link href="/admin/warehouse/" className="admin-btn-outline mt-3">Open Warehouse <ArrowRight size={15}/></Link>
      </section>
      {rowCapHit && <RowCapNotice noun="shipments" />}
      {refJoinNotice && <PartialJoinNotice messages={[refJoinNotice]} />}

      {/* ── KPI Stats ── */}
      {!isLoading && !error && <PageGrid className="grid-cols-2 sm:grid-cols-4">
        <StatCard label="Total Shipments" value={kpis.total} icon={Package} tone="brand" delay={0} />
        <StatCard label="In Transit" value={kpis.inTransit} icon={Navigation} tone="info" delay={1} />
        <StatCard label="In Customs" value={kpis.customs} icon={AlertTriangle} tone="warning" delay={2} />
        <StatCard label="Delivered" value={kpis.delivered} icon={Check} tone="success" delay={3} />
      </PageGrid>}

      {/* ── Transport Breakdown ── */}
      {!isLoading && !error && <SectionCard title="Transport Mode Breakdown" subtitle="Current fleet split across air, sea and land">
        <div className="flex flex-wrap items-center gap-4">
          {[
            { label: "Air", count: kpis.airCount, icon: Plane, color: "bg-blue-500" },
            { label: "Sea", count: kpis.seaCount, icon: Ship, color: "bg-cyan-500" },
            { label: "Land", count: kpis.landCount, icon: Truck, color: "bg-orange-500" },
          ].map((m) => (
            <div key={m.label} className="flex items-center gap-3">
              <div className={cn("flex h-8 w-8 items-center justify-center rounded-lg text-white", m.color)}>
                <m.icon className="h-4 w-4" />
              </div>
              <div>
                <p className="text-lg font-bold text-dark-900">{m.count}</p>
                <p className="text-xs text-dark-400">{m.label}</p>
              </div>
            </div>
          ))}
          {/* Visual bar */}
          <div className="w-full sm:flex-1 h-3 rounded-full bg-dark-100 overflow-hidden flex">
            {kpis.total > 0 && (
              <>
                <div className="bg-blue-500 h-full" style={{ width: `${(kpis.airCount / kpis.total) * 100}%` }} />
                <div className="bg-cyan-500 h-full" style={{ width: `${(kpis.seaCount / kpis.total) * 100}%` }} />
                <div className="bg-orange-500 h-full" style={{ width: `${(kpis.landCount / kpis.total) * 100}%` }} />
              </>
            )}
          </div>
        </div>
      </SectionCard>}

      {/* ── Search ── */}
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search shipments, orders, tracking or routes"
        className="max-w-md"
      />

      {/* ── Status chips ── */}
      <FilterChips<string>
        options={statusTabs.map((tab) => ({ value: tab, label: tab, count: tabCounts[tab] }))}
        value={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === reviewTab && (
        <p className="text-sm text-[var(--admin-text-muted)]">
          These shipments were delivered, but their customer orders are still open. Check for remaining packages before updating an order.
        </p>
      )}

      {/* ── Upcoming ETAs ── */}
      {!isLoading && !error && activeTab === "All" && kpis.upcomingETA.length > 0 && (
        <SectionCard title="Upcoming Arrivals" subtitle="Nearest estimated arrivals across active shipments">
          <div className="flex gap-3 overflow-x-auto pb-1">
            {kpis.upcomingETA.slice(0, 6).map((s) => (
              <button
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className="flex shrink-0 flex-col rounded-xl border border-dark-900/[0.06] px-4 py-3 hover:border-brand-300 hover:bg-brand-50/30 transition-all min-w-[160px]"
              >
                <span className="text-xs font-semibold text-dark-900">{s.reference}</span>
                <span className="text-[10px] text-dark-400">{s.origin} → {s.destination}</span>
                <span className={cn("mt-1 text-xs font-bold", getETAColor(s))}>
                  {getETAText(s)}
                </span>
                <span className="text-[10px] text-dark-300">{formatDate(s.estimated_arrival)}</span>
              </button>
            ))}
          </div>
        </SectionCard>
      )}

      {/* ── Shipments table ── */}
      <TableShell
        isLoading={isLoading}
        error={error}
        errorRetry={fetchShipments}
        hasData={filteredShipments.length > 0}
        filtered={!!search || activeTab !== "All"}
        emptyImage={EMPTY_IMAGES.shipments}
        emptyTitle="No shipments yet"
        emptySubtitle="Shipments appear here once packages are consolidated."
      >
      <div className="rounded-2xl bg-white border border-dark-900/[0.06] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table data-mobile-rows className="admin-table w-full">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Order</th>
                <th>Method</th>
                <th>Route</th>
                <th>Packages</th>
                <th>Status</th>
                <th>Departure</th>
                <th>ETA</th>
                <th>Tracking</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-900/[0.04]">
              {rowWindow.visible.map((shipment) => {
                  const MethodIcon = methodIcons[shipment.method] || Truck;
                  const order = shipmentOrder(shipment, orderRefs);
                  return (
                    <tr
                      key={shipment.id}
                      className="hover:bg-dark-50/50 transition-colors cursor-pointer"
                      onClick={() => setSelectedId(shipment.id)}
                    >
                      <td data-label="Reference" className="px-6 py-3.5">
                        <button type="button" onClick={() => setSelectedId(shipment.id)}
                          className="text-sm font-semibold text-[var(--action)] hover:underline">
                          {shipment.reference}
                        </button>
                      </td>
                      <td data-label="Order" className="px-6 py-3.5">
                        {shipment.order_id && order ? (
                          <Link
                            href={`/admin/orders?open=${shipment.order_id}`}
                            onClick={(e: React.MouseEvent) => e.stopPropagation()}
                            className="inline-flex flex-col gap-1 rounded-md px-1.5 py-1 text-xs hover:bg-brand-500/10"
                            title="Review customer status"
                          >
                            <span className="inline-flex items-center gap-1 font-semibold text-[var(--action)]">
                              <Link2 aria-hidden className="h-3.5 w-3.5" />
                              {order.reference}
                            </span>
                            <span className="text-[var(--admin-text-muted)]">{order.stage[0]}</span>
                            {order.review && <span className="font-semibold text-[var(--action)]">Review order</span>}
                          </Link>
                        ) : (
                          <span className="text-xs text-dark-300 dark:text-neutral-600">unlinked</span>
                        )}
                      </td>
                      <td data-label="Method" className="px-6 py-3.5">
                        <div className="flex items-center gap-2">
                          <MethodIcon className={cn("h-4 w-4", methodColors[shipment.method] || "text-dark-400")} />
                          <span className="text-sm text-dark-600 capitalize">{shipment.method}</span>
                        </div>
                      </td>
                      <td data-label="Route" className="px-6 py-3.5">
                        <div className="flex items-center gap-1.5 text-sm text-dark-500">
                          <MapPin className="h-3.5 w-3.5 text-dark-400" />
                          <span>{shipment.origin}</span>
                          <ArrowRight className="h-3 w-3 text-dark-300" />
                          <span>{shipment.destination}</span>
                        </div>
                      </td>
                      <td data-label="Packages" className="px-6 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <Package className="h-3.5 w-3.5 text-dark-400" />
                          <span
                            className="text-sm text-dark-600"
                            title={Number(shipment.total_packages) === 0 ? "Package count not recorded yet" : undefined}
                          >
                            {Number(shipment.total_packages) > 0 ? shipment.total_packages : "—"}
                          </span>
                        </div>
                      </td>
                      <td data-label="Status" className="px-6 py-3.5">
                        <select
                          aria-label={`Shipment status for ${shipment.reference}`}
                          value={shipment.status}
                          disabled={statusPending!==null}
                          onChange={(e) => {
                            e.stopPropagation();
                            handleStatusChange(shipment.id, e.target.value as Shipment["status"]);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "rounded-full border-0 px-2.5 py-0.5 text-xs font-medium capitalize focus:ring-2 focus:ring-brand-500/30 cursor-pointer",
                            statusColors[shipment.status] || "bg-dark-50 text-dark-500"
                          )}
                        >
                          {statusOptions.map((s) => (
                            <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
                          ))}
                        </select>
                      </td>
                      <td data-label="Departure" className="px-6 py-3.5">
                        <span className="text-sm text-dark-400">
                          {shipment.departure_date ? formatDate(shipment.departure_date) : "—"}
                        </span>
                      </td>
                      <td data-label="ETA" className="px-6 py-3.5">
                        <div>
                          <span className={cn("text-sm font-medium", getETAColor(shipment))}>
                            {getETAText(shipment)}
                          </span>
                          {shipment.estimated_arrival && (
                            <p className="text-[10px] text-dark-300">{formatDate(shipment.estimated_arrival)}</p>
                          )}
                        </div>
                      </td>
                      <td data-label="Tracking" className="px-6 py-3.5">
                        <span className="text-xs font-mono text-dark-500">
                          {shipment.tracking_number || "—"}
                        </span>
                      </td>
                      <td data-label="Actions" className="px-6 py-3.5">
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => openEdit(shipment)}
                            className="rounded-lg p-1.5 text-dark-400 hover:bg-dark-50 hover:text-brand-500 transition-colors"
                            title="Edit"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(shipment)}
                            className="rounded-lg p-1.5 text-dark-400 hover:bg-red-50 hover:text-red-500 transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                   );
                 })}
            </tbody>
          </table>
        </div>
        <RowWindowBar win={rowWindow} noun="shipments" />
        {filteredShipments.length > 0 && (
          <div className="border-t border-dark-900/[0.04] px-4 py-2.5 text-xs text-dark-400">
            {filteredShipments.length} of {shipments.length} shipments match
          </div>
        )}
      </div>
      </TableShell>

      {/* ── Shipment Detail Drawer ── */}
      <AnimatePresence>
        {selected && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/40"
              onClick={() => setSelectedId(null)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              ref={detailRef} role="dialog" aria-modal="true" aria-label="Shipment details"
              className="fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-dark-900/5 px-6 py-4">
                <div>
                  <h2 className="text-lg font-bold text-dark-900">{selected.reference}</h2>
                  <p className="text-xs text-dark-900/40">{selected.method.toUpperCase()} Shipment</p>
                </div>
                <button aria-label="Close shipment details" onClick={() => setSelectedId(null)} className="rounded-lg p-1.5 text-dark-900/50 hover:bg-dark-50">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 space-y-5 p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize", statusColors[selected.status])}>
                    {selected.status.replace(/_/g, " ")}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-dark-200 bg-dark-50 px-2.5 py-0.5 text-xs font-medium text-dark-600 capitalize">
                    {selected.method}
                  </span>
                </div>

                {/* Progress */}
                <div className="rounded-xl bg-dark-50 p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-dark-500">Shipment operational stage</span>
                    <span className="text-xs font-bold text-brand-600">
                      {statusWorkflow.includes(selected.status) ? "Stage "+(statusWorkflow.indexOf(selected.status)+1)+" of "+statusWorkflow.length : "Unverified stage"}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-dark-100 overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-600"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(0,statusWorkflow.indexOf(selected.status)+1) / statusWorkflow.length * 100}%` }}
                      transition={{ duration: 0.6 }}
                    />
                  </div>
                </div>

                <section aria-label="Customer tracking" className="rounded-xl border border-[var(--admin-border)] p-4">
                  <p className="flex items-center gap-2 text-xs font-semibold text-[var(--admin-text-muted)]">
                    <Link2 aria-hidden className="h-4 w-4 text-[var(--action)]" />
                    Customer tracking {linkedOrder && <span>· {linkedOrder.reference}</span>}
                  </p>
                  {linkedOrder ? (
                    <>
                      <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-semibold text-[var(--admin-text)]">{linkedOrder.stage[0]}</span>
                        <span lang="so" className="text-xs text-[var(--admin-text-muted)]">{linkedOrder.stage[1]}</span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[var(--admin-text-muted)]">
                        {linkedOrder.review
                          ? "This shipment is delivered. Check for other packages before marking the whole order delivered."
                          : "The app shows the order status. Update it separately in Orders when the customer’s delivery stage changes."}
                      </p>
                      <Link href={`/admin/orders?open=${selected.order_id}`} className="admin-btn-outline mt-3 text-xs">
                        Review customer status <ArrowRight aria-hidden className="h-3.5 w-3.5" />
                      </Link>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--admin-text-muted)]">No direct order assigned. Review the package manifest for linked customer orders.</p>
                  )}
                </section>

                <ShipmentManifestPanel key={selected.id} shipmentId={selected.id} recordedCount={Number(selected.total_packages)||0}/>
                {/* Status timeline */}
                <div>
                  <p className="text-xs font-semibold text-dark-900/50 uppercase tracking-wider mb-3">Status Timeline</p>
                  <div className="space-y-1">
                    {statusWorkflow.map((s, idx) => {
                      const currentIdx = statusWorkflow.indexOf(selected.status);
                      const isCompleted = idx === currentIdx;
                      const isCurrent = idx === currentIdx;
                      return (
                        <button
                          key={s}
                          disabled={statusPending!==null || isCurrent}
                          onClick={() => handleStatusChange(selected.id, s as Shipment["status"])}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-all text-left",
                            isCurrent ? "bg-brand-50 text-brand-700 border border-brand-200"
                              : isCompleted ? "bg-emerald-50 text-emerald-700"
                              : "text-dark-400 hover:bg-dark-50"
                          )}
                        >
                          <div className={cn(
                            "flex h-5 w-5 items-center justify-center rounded-full shrink-0",
                            isCompleted ? "bg-emerald-500 text-white" : "bg-dark-100 text-dark-400"
                          )}>
                            {isCompleted ? <Check className="h-3 w-3" /> : <span className="h-2 w-2 rounded-full bg-dark-300" />}
                          </div>
                          <span className="flex-1 capitalize">{s.replace(/_/g, " ")}</span>
                          {isCurrent && (
                            <span className="rounded-full bg-brand-500 px-2 py-0.5 text-[10px] font-bold text-white">CURRENT</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Details */}
                <div className="space-y-3 rounded-2xl bg-dark-50 p-4">
                  <div className="space-y-3">
                    {[
                      { label: "Origin", value: selected.origin, icon: MapPin },
                      { label: "Destination", value: selected.destination, icon: MapPin },
                      { label: "Departure", value: selected.departure_date ? formatDate(selected.departure_date) : "—", icon: Calendar },
                      { label: "ETA", value: selected.estimated_arrival ? formatDate(selected.estimated_arrival) : "—", icon: Clock },
                      { label: "Tracking", value: selected.tracking_number || "—", icon: Navigation },
                      { label: "Carrier", value: selected.carrier || "—", icon: Truck },
                      { label: "Container", value: selected.container_number || "—", icon: Package },
                      {
                        label: "Weight / CBM",
                        value: `${selected.total_weight_kg != null && Number(selected.total_weight_kg) > 0 ? `${selected.total_weight_kg} kg` : "not weighed"}${
                          selected.chargeable_weight_kg != null ? ` (chargeable ${selected.chargeable_weight_kg} kg)` : ""
                        } · ${selected.total_cbm != null ? `${selected.total_cbm} CBM` : "CBM not measured"}`,
                        icon: Package,
                      },
                      {
                        label: "Freight cost",
                        value: selected.freight_cost != null ? `$${Number(selected.freight_cost).toFixed(2)}` : "not quoted",
                        icon: Package,
                      },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-3">
                        <item.icon className="h-4 w-4 text-dark-400 shrink-0" />
                        <div>
                          <p className="text-[10px] text-dark-900/40 uppercase tracking-wider">{item.label}</p>
                          <p className="text-sm font-semibold text-dark-900">{item.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Staff-only notes, kept separate from the customer-facing facts */}
                {selected.notes && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-500/20 dark:bg-amber-500/5">
                    <p className="text-[10px] uppercase tracking-wider text-amber-700 dark:text-amber-400">Internal notes (staff only)</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-dark-800 dark:text-neutral-200">{selected.notes}</p>
                  </div>
                )}

                {/* Quick actions */}
                <div className="flex gap-3">
                  <button
                    onClick={() => { setSelectedId(null); openEdit(selected); }}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-dark-100 bg-white px-4 py-2.5 text-sm font-medium text-dark-600 hover:bg-dark-50 transition-colors"
                  >
                    <Pencil className="h-4 w-4" />
                    Edit
                  </button>
                  <button
                    onClick={() => { setSelectedId(null); setDeleteTarget(selected); }}
                    className="flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ── Create / Edit Panel ── */}
      <SidePanel
        open={isModalOpen}
        onClose={() => { setIsModalOpen(false); setEditingId(null); }}
        title={editingId ? "Edit Shipment" : "Create Shipment"}
        subtitle="Route, schedule and tracking details"
        width="max-w-xl"
        footer={
          <>
            <button onClick={() => { setIsModalOpen(false); setEditingId(null); }} className="admin-btn-ghost">Cancel</button>
            <button onClick={handleSave} disabled={saving} className="admin-btn-primary">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {editingId ? "Update" : "Create"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <RecordPicker kind="order" value={form.order_id} display={orderRefs[form.order_id]?.order_number || orderRefs[form.order_id]?.reference || undefined} onChange={updateField("order_id")} />
          <FormInput label="Reference" name="reference" value={form.reference} onChange={updateField("reference")} placeholder="e.g. SHP-001" required />
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-dark-700">Method <span className="text-red-500">*</span></label>
            <select
              value={form.method}
              onChange={(e) => updateField("method")(e.target.value)}
              className="w-full rounded-xl border border-dark-200 bg-white px-3.5 py-2.5 text-sm text-dark-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 transition-all"
            >
              <option value="air">Air Freight</option>
              <option value="sea">Sea Freight</option>
              <option value="land">Land Transport</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Origin" name="origin" value={form.origin} onChange={updateField("origin")} placeholder="e.g. Guangzhou, China" required />
            <FormInput label="Destination" name="destination" value={form.destination} onChange={updateField("destination")} placeholder="e.g. Mogadishu, Somalia" required />
          </div>
          <FormInput label="Total Packages" name="total_packages" value={form.total_packages} onChange={updateField("total_packages")} type="number" min={0} placeholder="Leave blank if not counted yet (stored as 0)" />
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Departure Date" name="departure_date" value={form.departure_date} onChange={updateField("departure_date")} type="text" placeholder="YYYY-MM-DD" />
            <FormInput label="Estimated Arrival" name="estimated_arrival" value={form.estimated_arrival} onChange={updateField("estimated_arrival")} type="text" placeholder="YYYY-MM-DD" />
          </div>
          <FormInput label="Tracking Number" name="tracking_number" value={form.tracking_number} onChange={updateField("tracking_number")} placeholder="e.g. SF123456789" />
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Carrier" name="carrier" value={form.carrier} onChange={updateField("carrier")} placeholder="e.g. Ethiopian Airlines Cargo" />
            <FormInput label="Container No." name="container_number" value={form.container_number} onChange={updateField("container_number")} placeholder="e.g. MSCU1234567" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Total Weight (kg)" name="total_weight_kg" value={form.total_weight_kg} onChange={updateField("total_weight_kg")} type="number" min={0} placeholder="Blank = not weighed (stores 0)" />
            <FormInput label="Chargeable Weight (kg)" name="chargeable_weight_kg" value={form.chargeable_weight_kg} onChange={updateField("chargeable_weight_kg")} type="number" min={0} placeholder="Blank = not billed yet" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormInput label="Total CBM" name="total_cbm" value={form.total_cbm} onChange={updateField("total_cbm")} type="number" min={0} placeholder="Blank = not measured" />
            <FormInput label="Freight Cost (USD)" name="freight_cost" value={form.freight_cost} onChange={updateField("freight_cost")} type="number" min={0} placeholder="Blank = not quoted" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-dark-700">Internal notes</label>
            <textarea
              value={form.notes}
              onChange={(e) => updateField("notes")(e.target.value)}
              rows={3}
              placeholder="Stuffing notes, customs paperwork, damage reports — staff only"
              className="w-full rounded-xl border border-dark-200 bg-white px-3.5 py-2.5 text-sm text-dark-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 transition-all"
            />
            <p className="text-[11px] text-dark-400">Never shown to customers.</p>
          </div>
        </div>
      </SidePanel>

      {/* ── Delete ConfirmDialog ── */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Shipment"
        message={`Are you sure you want to delete "${deleteTarget?.reference}"? This action cannot be undone.`}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        confirmText="Delete"
        loading={deleting}
        danger
      />
    </div>
  );
}
