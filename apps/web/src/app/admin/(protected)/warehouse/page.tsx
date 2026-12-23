"use client";

import { RecordPicker } from "@/components/admin/RecordPicker";
import { mutate } from "@/lib/admin/mutations";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useState, useMemo, useRef, useCallback } from "react";
import Link from "next/link";
import { useLiveVersion } from "@/lib/admin/live-store";
import { customerLabels } from "@/lib/admin/mobileOrder";
import { PartialJoinNotice } from "@/components/admin/PartialJoinNotice";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage, getOrderRefsByIds, type OrderRefRow } from "@/lib/admin/supabase-data";
import { cn, formatDate } from "@/lib/utils";
import { Package, CheckCircle2, AlertCircle, Plus, Pencil, Trash2, Loader2, RefreshCw, ArrowRight, Truck, Link2 } from "lucide-react";
import {
  PageHeader,
  PageGrid,
  StatCard,
  SearchInput,
  FilterChips,
  TableShell,
  SidePanel,
  EMPTY_IMAGES,
} from "@/components/admin/ui";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { RowCapNotice } from "@/components/admin/RowCapNotice";
import { RowWindowBar } from "@/components/admin/RowWindowBar";
import { useRowWindow } from "@/lib/admin/useRowWindow";
import { useToast } from "@/components/admin/Toast";
import FormInput from "@/components/admin/FormInput";

const statusTabs = ["All", "Received", "Inspected", "Consolidated", "Shipped", "Unlinked"] as const;

/* Row shape matching the LIVE warehouse_packages schema (no dimensions/notes/
   location/customer_id columns — those don't exist in Supabase). Kept local
   because the shared WarehousePackage type in @/types still carries the dead
   `dimensions` object. */
interface WarehousePackageRow {
  id: string;
  barcode: string;
  order_id?: string | null;
  weight_kg: number | null;
  length_cm?: number | null;
  width_cm?: number | null;
  height_cm?: number | null;
  status: "received" | "inspected" | "consolidated" | "shipped";
  photos?: string[] | null;
  inspection_notes?: string | null;
  received_at?: string | null;
}

const statusOptions: WarehousePackageRow["status"][] = [
  "received",
  "inspected",
  "consolidated",
  "shipped",
];

/* Aligned with the shared StatusBadge palette */
const statusColors: Record<string, string> = {
  received: "bg-violet-50 text-violet-700",
  inspected: "bg-amber-50 text-amber-700",
  consolidated: "bg-sky-50 text-sky-700",
  shipped: "bg-sky-50 text-sky-700",
};

interface PackageFormState {
  barcode: string;
  order_id: string;
  weight_kg: string;
  length_cm: string;
  width_cm: string;
  height_cm: string;
  inspection_notes: string;
}

const emptyForm: PackageFormState = {
  barcode: "",
  order_id: "",
  weight_kg: "",
  length_cm: "",
  width_cm: "",
  height_cm: "",
  inspection_notes: "",
};

/** Nullable number from a form input: "" / invalid → null (column is nullable). */
function numOrNull(v: string): number | null {
  if (v.trim() === "") return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

export default function WarehousePage() {
  const [packages, setPackages] = useState<WarehousePackageRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<string>("All");
  const [orderRefs,setOrderRefs]=useState<Record<string,OrderRefRow>>({});
  const [joinNotice,setJoinNotice]=useState<string|null>(null);
  const latest=useRef(0);
  const statusLock=useRef(false);
  const liveVersion=useLiveVersion(["orders","shipments"]);

  const { success, error: toastError } = useToast();

  // Receive panel
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiveForm, setReceiveForm] = useState<PackageFormState>(emptyForm);
  const [receiveLoading, setReceiveLoading] = useState(false);

  // Edit panel
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<PackageFormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLoading, setEditLoading] = useState(false);

  // Status update loading per row
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<WarehousePackageRow | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Set when a fetch returned a full 1000-row page — the read cap hides older rows.
  const [rowCapHit, setRowCapHit] = useState(false);

  const fetchPackages = useCallback(async () => {
    const request=++latest.current;
    try {
      setIsLoading(true);
      setError(null);
      /* Named projection. Left out: `video_url`, `purchase_id`,
       * `consolidation_id`, `received_by`, `inspected_at`, `quantity`,
       * `repacked` and `created_at` — all present on the live table, none read by
       * this screen (`WarehousePackageRow` above is the exact contract). */
      const { data, error: fetchError } = await supabase
        .from("warehouse_packages")
        .select("id, barcode, order_id, weight_kg, length_cm, width_cm, height_cm, status, photos, inspection_notes, received_at")
        .order("received_at", { ascending: false })
        .limit(1000);

      if (request!==latest.current)return;
      if (fetchError) throw fetchError;
      const rows = (data as WarehousePackageRow[]) || [];
      setPackages(rows);
      setRowCapHit(rows.length >= 1000);
      const ids=[...new Set(rows.flatMap(p=>p.order_id?[p.order_id]:[]))];
      try { const {rows:refs,failedBatches}=await getOrderRefsByIds(ids); if(request!==latest.current)return;setOrderRefs(Object.fromEntries(refs.map(x=>[x.id,x])));setJoinNotice(failedBatches?"Some linked order references are unavailable.":null); } catch { if(request!==latest.current)return;setOrderRefs({});setJoinNotice("Linked order data unavailable. Retry."); }
    } catch (err) {
      if(request===latest.current)setError(adminErrorMessage(err, "Failed to load warehouse data"));
    } finally {
      if(request===latest.current)setIsLoading(false);
    }
  }, []);

  useLoaderEffect(() => fetchPackages(), [fetchPackages,liveVersion]);
  useLoaderEffect(()=>{const target=new URLSearchParams(window.location.search).get("package"); if(target && /^[a-f0-9-]{36}$/i.test(target))setSearch(target);},[]);

  const filteredPackages = useMemo(() => {
    return packages.filter((pkg) => {
      const query=search.trim().toLowerCase();
      const order=pkg.order_id?orderRefs[pkg.order_id]:undefined;
      const matchesSearch = !query || pkg.barcode.toLowerCase().includes(query) || pkg.id.toLowerCase().includes(query) ||
        (pkg.order_id ?? "").toLowerCase().includes(query) || order?.reference?.toLowerCase().includes(query) || order?.order_number?.toLowerCase().includes(query);
      const matchesTab = activeTab==="Unlinked" ? !pkg.order_id : activeTab === "All" || pkg.status === activeTab.toLowerCase();

      return matchesSearch && matchesTab;
    });
  }, [packages, search, activeTab, orderRefs]);

  /* Renders one window of rows; KPIs and the CSV export keep reading the
   * full `filteredPackages` list, so nothing they report changes. */
  const rowWindow = useRowWindow(filteredPackages);

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { All: packages.length };
    packages.forEach((pkg) => {
      const key = pkg.status.charAt(0).toUpperCase() + pkg.status.slice(1);
      counts[key] = (counts[key] || 0) + 1;
      if(!pkg.order_id)counts.Unlinked=(counts.Unlinked||0)+1;
    });
    return counts;
  }, [packages]);

  const validSize = (form: PackageFormState) => {
    const measurements = [form.weight_kg, form.length_cm, form.width_cm, form.height_cm];
    return measurements.every((v) => !v || (Number.isFinite(Number(v)) && Number(v) > 0));
  };

  const handleReceive = async () => {
    if (!receiveForm.barcode.trim() || !receiveForm.weight_kg) {
      toastError("Barcode and weight are required");
      return;
    }
    if (!validSize(receiveForm)) return toastError("Weight and any dimensions must be positive numbers.");
    setReceiveLoading(true);
    try {
      const payload = {
        barcode: receiveForm.barcode.trim(),
        order_id: receiveForm.order_id.trim() || null,
        weight_kg: Number(receiveForm.weight_kg),
        length_cm: numOrNull(receiveForm.length_cm),
        width_cm: numOrNull(receiveForm.width_cm),
        height_cm: numOrNull(receiveForm.height_cm),
        inspection_notes: receiveForm.inspection_notes.trim() || null,
        status: "received" as const,
        received_at: new Date().toISOString(),
      };

      await mutate("warehouse_packages", { op: "insert", payload });
      success("Package received");
      setReceiveOpen(false);
      setReceiveForm(emptyForm);
      await fetchPackages();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to receive package"));
    } finally {
      setReceiveLoading(false);
    }
  };

  const handleStatusChange = async (pkg: WarehousePackageRow, status: WarehousePackageRow["status"]) => {
    if (status === pkg.status || statusLock.current) return;
    statusLock.current=true;
    setStatusUpdatingId(pkg.id);
    try {
      await mutate("warehouse_packages", { op: "update", id: pkg.id, payload: { status } });
      setPackages((prev) =>
        prev.map((p) => (p.id === pkg.id ? { ...p, status } : p))
      );
      success(`Status updated to ${status}`);
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to update status"));
    } finally {
      statusLock.current=false;
      setStatusUpdatingId(null);
    }
  };

  const openEdit = (pkg: WarehousePackageRow) => {
    setEditingId(pkg.id);
    setEditForm({
      barcode: pkg.barcode,
      order_id: pkg.order_id ?? "",
      weight_kg: String(pkg.weight_kg ?? ""),
      length_cm: pkg.length_cm == null ? "" : String(pkg.length_cm),
      width_cm: pkg.width_cm == null ? "" : String(pkg.width_cm),
      height_cm: pkg.height_cm == null ? "" : String(pkg.height_cm),
      inspection_notes: pkg.inspection_notes ?? "",
    });
    setEditOpen(true);
  };

  const handleEdit = async () => {
    if (!editingId) return;
    if (!editForm.barcode.trim() || !editForm.weight_kg) {
      toastError("Barcode and weight are required");
      return;
    }
    if (!validSize(editForm)) return toastError("Weight and any dimensions must be positive numbers.");
    setEditLoading(true);
    try {
      const payload = {
        barcode: editForm.barcode.trim(),
        order_id: editForm.order_id.trim() || null,
        weight_kg: Number(editForm.weight_kg),
        length_cm: numOrNull(editForm.length_cm),
        width_cm: numOrNull(editForm.width_cm),
        height_cm: numOrNull(editForm.height_cm),
        inspection_notes: editForm.inspection_notes.trim() || null,
      };

      await mutate("warehouse_packages", { op: "update", id: editingId, payload });
      success("Package updated");
      setEditOpen(false);
      setEditingId(null);
      await fetchPackages();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to update package"));
    } finally {
      setEditLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await mutate("warehouse_packages", { op: "delete", id: deleteTarget.id });
      success("Package deleted");
      setDeleteTarget(null);
      setPackages((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to delete package"));
    } finally {
      setDeleteLoading(false);
    }
  };

  const filtersActive = search !== "" || activeTab !== "All";

  return (
    <div>
      <PageHeader
        title="Warehouse"
        subtitle="Intake, inspection and consolidation at the Guangzhou hub"
        actions={
          <> <button onClick={fetchPackages} disabled={isLoading} className="admin-btn-outline"><RefreshCw size={15} className={isLoading?"animate-spin":""}/> Refresh</button>
          <button onClick={() => setReceiveOpen(true)} className="admin-btn-primary">
            <Plus className="h-4 w-4" />
            Receive Package
          </button></>
        }
      />

      <section className="mb-5 rounded-2xl border border-[#f5d2b7] bg-gradient-to-br from-[#fff4e8] to-[#fffdfa] p-5 text-[#43281a]" aria-label="Warehouse operations">
        <p className="flex items-center gap-2 text-xs font-bold tracking-widest text-[#b74a17]"><Package size={15}/> FULFILMENT · INTAKE TO DISPATCH</p>
        <h2 className="mt-2 text-xl font-bold">One package, one traceable handoff.</h2>
        <p className="mt-2 text-sm text-[#74513d]">Receive, inspect and consolidate packages linked to customer orders. Warehouse stages are internal; customer mobile tracking changes through the linked order.</p>
        <Link href="/admin/shipments/" className="admin-btn-outline mt-3">Open Shipments <ArrowRight size={15}/></Link>
      </section>
      {rowCapHit && <RowCapNotice noun="packages" />}
      {joinNotice && <PartialJoinNotice messages={[joinNotice]} />}

      {!isLoading && !error && (
        <PageGrid>
          <StatCard
            label="Pending Inspection"
            value={tabCounts["Received"] || 0}
            icon={Package}
            tone="violet"
            delay={0}
          />
          <StatCard
            label="Inspection complete"
            value={tabCounts["Inspected"] || 0}
            icon={AlertCircle}
            tone="info"
            delay={1}
          />
          <StatCard
            label="Ready to Ship"
            value={tabCounts["Consolidated"] || 0}
            icon={CheckCircle2}
            tone="success"
            delay={2}
          />
          <StatCard label="Shipped" value={tabCounts["Shipped"]||0} icon={Truck} tone="brand" delay={3}/>
        </PageGrid>
      )}

      <div className="space-y-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by barcode, ID, or order…"
          className="w-full sm:max-w-sm"
        />

        <FilterChips<string>
          options={statusTabs.map((tab) => ({
            value: tab as string,
            label: tab,
            count: tabCounts[tab],
          }))}
          value={activeTab}
          onChange={setActiveTab}
        />

        <TableShell
          isLoading={isLoading}
          error={error}
          hasData={filteredPackages.length > 0}
          filtered={filtersActive}
          emptyImage={EMPTY_IMAGES.orders}
          emptyTitle="Warehouse is clear"
          emptySubtitle="Packages arrive here after purchase."
          emptyAction={
            <button onClick={() => setReceiveOpen(true)} className="admin-btn-primary">
              <Plus className="h-4 w-4" />
              Receive Package
            </button>
          }
          errorRetry={fetchPackages}
        >
          <div className="overflow-hidden rounded-2xl border border-dark-900/[0.06] bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table data-mobile-rows className="admin-table w-full">
                <thead>
                  <tr>
                    <th>Barcode</th>
                    <th>Customer order</th>
                    <th>Status</th>
                    <th>Weight</th>
                    <th>Dimensions</th>
                    <th>Photos</th>
                    <th>Received</th>
                    <th>Notes</th>
                    <th className="text-right!">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rowWindow.visible.map((pkg) => (
                    <tr key={pkg.id}>
                      <td data-label="Barcode">
                        <span className="font-mono text-[13px] font-semibold text-dark-900">
                          {pkg.barcode}
                        </span>
                      </td>
                      <td data-label="Customer order">
                        {pkg.order_id ? <Link href={"/admin/orders?open="+pkg.order_id} className="inline-flex flex-col gap-1 text-xs">
                        <span className="flex items-center gap-1 font-semibold text-[var(--action)]"><Link2 size={13}/>{orderRefs[pkg.order_id]?.order_number||orderRefs[pkg.order_id]?.reference||"Linked order"}</span>
                        <span className="text-[var(--admin-text-muted)]">{customerLabels(orderRefs[pkg.order_id]?.status||"").stage[0]}</span></Link> : <span className="text-xs text-[var(--admin-text-muted)]">Unlinked</span>}
                      </td>
                      <td data-label="Status">
                        {statusUpdatingId === pkg.id ? (
                          <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                        ) : (
                          <select
                            value={pkg.status}
                            aria-label={"Warehouse status for "+pkg.barcode}
                            disabled={statusUpdatingId!==null}
                            onChange={(e) =>
                              handleStatusChange(pkg, e.target.value as WarehousePackageRow["status"])
                            }
                            className={cn(
                              "cursor-pointer rounded-full border-0 py-0.5 pl-2 pr-7 text-xs font-medium capitalize outline-none focus:ring-2 focus:ring-brand-500/30 transition-colors",
                              statusColors[pkg.status] || "bg-dark-50 text-dark-500"
                            )}
                          >
                            {statusOptions.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td data-label="Weight">
                        <span className="text-dark-600">{pkg.weight_kg==null?"—":pkg.weight_kg+" kg"}</span>
                      </td>
                      <td data-label="Dimensions">
                        <span className="text-dark-500">
                          {[
                            pkg.length_cm,
                            pkg.width_cm,
                            pkg.height_cm,
                          ].some((v) => v != null)
                            ? `${pkg.length_cm ?? "—"}×${pkg.width_cm ?? "—"}×${pkg.height_cm ?? "—"} cm`
                            : "—"}
                        </span>
                      </td>
                      <td data-label="Photos">
                        <span className="text-dark-500">
                          {(pkg.photos?.length ?? 0)} photo{(pkg.photos?.length ?? 0) !== 1 ? "s" : ""}
                        </span>
                      </td>
                      <td data-label="Received">
                        <span className="text-dark-900/45">
                          {pkg.received_at ? formatDate(pkg.received_at) : "—"}
                        </span>
                      </td>
                      <td data-label="Notes">
                        <span className="block max-w-[150px] truncate text-dark-900/45">
                          {pkg.inspection_notes || "—"}
                        </span>
                      </td>
                      <td data-label="Actions" className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openEdit(pkg)}
                            className="rounded-lg p-1.5 text-dark-900/40 transition-all hover:bg-dark-900/5 hover:text-brand-600"
                            aria-label="Edit package"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => setDeleteTarget(pkg)}
                            className="rounded-lg p-1.5 text-dark-900/40 transition-all hover:bg-error/10 hover:text-error"
                            aria-label="Delete package"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <RowWindowBar win={rowWindow} noun="packages" />
            {filteredPackages.length > 0 && (
              <div className="border-t border-dark-900/[0.06] px-4 py-2.5 text-xs text-dark-900/40">
                {filteredPackages.length} of {packages.length} packages match
              </div>
            )}
          </div>
        </TableShell>
      </div>

      {/* Receive package panel */}
      <SidePanel
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        title="Receive Package"
        subtitle="Register a package at intake"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setReceiveOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleReceive}
              disabled={receiveLoading}
              className="admin-btn-primary"
            >
              {receiveLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              Receive
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormInput
            label="Barcode"
            name="barcode"
            value={receiveForm.barcode}
            onChange={(v) => setReceiveForm((f) => ({ ...f, barcode: v }))}
            placeholder="Scan or enter barcode"
            required
          />
          <RecordPicker kind="order" value={receiveForm.order_id}
            onChange={(v) => setReceiveForm((f) => ({ ...f, order_id: v }))} />
          <FormInput
            label="Weight (kg)"
            name="weight_kg"
            type="number"
            min={0}
            step={0.01}
            value={receiveForm.weight_kg}
            onChange={(v) => setReceiveForm((f) => ({ ...f, weight_kg: v }))}
            placeholder="0.00"
            required
          />
          <div className="grid grid-cols-3 gap-3">
            <FormInput
              label="Length (cm)"
              name="length_cm"
              type="number"
              min={0}
              step={0.1}
              value={receiveForm.length_cm}
              onChange={(v) => setReceiveForm((f) => ({ ...f, length_cm: v }))}
              placeholder="—"
            />
            <FormInput
              label="Width (cm)"
              name="width_cm"
              type="number"
              min={0}
              step={0.1}
              value={receiveForm.width_cm}
              onChange={(v) => setReceiveForm((f) => ({ ...f, width_cm: v }))}
              placeholder="—"
            />
            <FormInput
              label="Height (cm)"
              name="height_cm"
              type="number"
              min={0}
              step={0.1}
              value={receiveForm.height_cm}
              onChange={(v) => setReceiveForm((f) => ({ ...f, height_cm: v }))}
              placeholder="—"
            />
          </div>
          <FormInput
            label="Inspection Notes"
            name="inspection_notes"
            textarea
            rows={4}
            value={receiveForm.inspection_notes}
            onChange={(v) => setReceiveForm((f) => ({ ...f, inspection_notes: v }))}
            placeholder="Condition at intake, any damage, quantity check..."
          />
        </div>
      </SidePanel>

      {/* Edit package panel */}
      <SidePanel
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Package"
        subtitle={editingId ? `Package ${editForm.barcode || editingId}` : undefined}
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button type="button" onClick={handleEdit} disabled={editLoading} className="admin-btn-primary">
              {editLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormInput
            label="Barcode"
            name="barcode"
            value={editForm.barcode}
            onChange={(v) => setEditForm((f) => ({ ...f, barcode: v }))}
            placeholder="Barcode"
            required
          />
          <RecordPicker kind="order" value={editForm.order_id}
            onChange={(v) => setEditForm((f) => ({ ...f, order_id: v }))} />
          <FormInput
            label="Weight (kg)"
            name="weight_kg"
            type="number"
            min={0}
            step={0.01}
            value={editForm.weight_kg}
            onChange={(v) => setEditForm((f) => ({ ...f, weight_kg: v }))}
            placeholder="0.00"
            required
          />
          <div className="grid grid-cols-3 gap-3">
            <FormInput
              label="Length (cm)"
              name="length_cm"
              type="number"
              min={0}
              step={0.1}
              value={editForm.length_cm}
              onChange={(v) => setEditForm((f) => ({ ...f, length_cm: v }))}
              placeholder="—"
            />
            <FormInput
              label="Width (cm)"
              name="width_cm"
              type="number"
              min={0}
              step={0.1}
              value={editForm.width_cm}
              onChange={(v) => setEditForm((f) => ({ ...f, width_cm: v }))}
              placeholder="—"
            />
            <FormInput
              label="Height (cm)"
              name="height_cm"
              type="number"
              min={0}
              step={0.1}
              value={editForm.height_cm}
              onChange={(v) => setEditForm((f) => ({ ...f, height_cm: v }))}
              placeholder="—"
            />
          </div>
          <FormInput
            label="Inspection Notes"
            name="inspection_notes"
            textarea
            rows={4}
            value={editForm.inspection_notes}
            onChange={(v) => setEditForm((f) => ({ ...f, inspection_notes: v }))}
            placeholder="Inspection notes..."
          />
        </div>
      </SidePanel>

      {/* Delete confirm dialog */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Package"
        message={
          deleteTarget
            ? `Are you sure you want to delete package "${deleteTarget.barcode}"? This action cannot be undone.`
            : ""
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleteLoading}
        confirmText="Delete"
      />
    </div>
  );
}
