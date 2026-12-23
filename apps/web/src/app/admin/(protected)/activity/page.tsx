"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, RefreshCw, Activity, Clock3, FilterX, Users, Layers3 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useDebouncedFilterValue } from "@/components/admin/useUrlFilters";
import { FilterChips, PageHeader, SearchInput, TableShell } from "@/components/admin/ui";
import { downloadCsv, stamp, toCsv, type CsvColumn } from "@/lib/admin/csv";
import { adminErrorMessage } from "@/lib/admin/supabase-data";
import { formatDateTime } from "@/lib/utils";

const SIZE = 30;
const actions = { insert: "Created", update: "Updated", delete: "Deleted", bulk_update: "Bulk update" };
const entities = ["orders", "quotes", "payments", "shipments", "sourcing_requests", "warehouse_packages",
  "notifications", "source_products", "marketplace_accounts", "staff_profiles", "categories", "support_tickets"];
interface Entry {
  id: string; created_at: string; actor_email: string | null; action: keyof typeof actions;
  entity: string; entity_id: string | null;
}
const columns: CsvColumn<Entry>[] = [
  { header: "Time (UTC)", value: r => r.created_at },
  { header: "Staff", value: r => r.actor_email },
  { header: "Action", value: r => r.action },
  { header: "Table", value: r => r.entity },
  { header: "Record ID", value: r => r.entity_id },
  { header: "Event ID", value: r => r.id },
];

export default function ActivityPage() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [entity, setEntity] = useState("");
  const [action, setAction] = useState("");
  const [staff, setStaff] = useState("");
  const [period, setPeriod] = useState("all");
  const [page, setPage] = useState(0);
  const [version, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useDebouncedFilterValue(staff, setStaff);
  const reset = () => { setPage(0); refresh(n => n+1); };

  useLoaderEffect(async ({ cancelled }) => {
    setLoading(true);
    setError(null);
    try {
      // Never download before/after snapshots. Those can include sensitive
      // fields from records unrelated to the task being investigated.
      let request = supabase.from("admin_audit_log")
        .select("id,created_at,actor_email,action,entity,entity_id")
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(page * SIZE, (page + 1) * SIZE);
      if (period !== "all") request = request.gte("created_at", new Date(Date.now() - Number(period) * 86400000).toISOString());
      if (entity) request = request.eq("entity", entity);
      if (action) request = request.eq("action", action);
      const term = staff.trim();
      if (/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(term)) request = request.eq("entity_id", term);
      else if (term) request = request.ilike("actor_email", "%" + term.replace(/[\\%_]/g, "\\$&") + "%");
      const { data, error } = await request;
      if (error) throw error;
      if (!cancelled()) setRows((data ?? []) as Entry[]);
    } catch (e) {
      if (!cancelled()) { setRows([]); setError(adminErrorMessage(e, "Could not read activity.")); }
    } finally {
      if (!cancelled()) setLoading(false);
    }
  }, [page, entity, action, staff, version, period]);
  const visible = rows.slice(0, SIZE);
  const stats = [
    { label: "Events on this page", value: visible.length, icon: Activity },
    { label: "Named staff", value: new Set(visible.map(row => row.actor_email).filter(Boolean)).size, icon: Users },
    { label: "Areas represented", value: new Set(visible.map(row => row.entity)).size, icon: Layers3 },
  ];
  const filtered = !!(staff || action || entity || period !== "all");
  return <div className="space-y-5">
    <PageHeader title="Activity log" subtitle="Changes recorded by the staff audit service. Times are local."
      actions={<>
        <button className="admin-btn-outline" onClick={reset} disabled={loading}><RefreshCw size={15}/> Refresh</button>
        <button className="admin-btn-primary" disabled={loading || !rows.length}
          onClick={() => downloadCsv("staff-activity-" + stamp(), toCsv(columns, visible))}>
          <Download size={15}/> Export page
        </button>
      </>} />
    <section aria-label="Current page summary" className="grid gap-3 sm:grid-cols-3">
      {stats.map(({label, value, icon: Icon}) => <div key={label} className="rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-4">
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--admin-text)]"><span>{label}</span><span className="rounded-xl bg-orange-100 p-2 text-orange-700"><Icon size={17}/></span></div>
        <div className="mt-2 text-2xl font-semibold text-[var(--admin-text)] tabular-nums">{loading || error ? "—" : value}</div>
      </div>)}
    </section>
    <div className="rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--admin-text)]">Investigate changes</p>
        <button className="admin-btn-outline" disabled={!filtered && !query} onClick={() => { setQuery(""); setStaff(""); setEntity(""); setAction(""); setPeriod("all"); setPage(0); }}><FilterX size={15}/> Clear filters</button>
      </div>
    <div className="flex flex-wrap gap-3">
      <SearchInput placeholder="Staff email or full record ID" className="min-w-0 flex-[3_1_260px]"
        value={query} onChange={value => { setQuery(value); setPage(0); }}/>
      <select aria-label="Area" className="admin-input flex-[1_1_180px] capitalize" value={entity}
        onChange={e => { setPage(0); setEntity(e.target.value); }}>
        <option value="">All areas</option>
        {entities.map(e => <option key={e} value={e}>{e.replaceAll("_", " ")}</option>)}
      </select>
      <select aria-label="Time range" className="admin-input flex-[1_1_160px]" value={period}
        onChange={e => { setPage(0); setPeriod(e.target.value); }}>
        <option value="all">All time</option><option value="1">Past 24 hours</option><option value="7">Past 7 days</option><option value="30">Past 30 days</option>
      </select>
    </div>
    <FilterChips value={action} onChange={value => { setAction(value); setPage(0); }}
      options={[{ value: "", label: "All changes" }, ...Object.entries(actions).map(([value,label]) => ({value,label}))]} />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--admin-text)]"><span className="inline-flex items-center gap-1"><Clock3 size={14}/> Latest first · local time</span><span>Page {page + 1} · export includes only this page</span></div>
    <TableShell isLoading={loading} error={error} errorRetry={reset} hasData={!!rows.length} filtered={filtered}
      emptyTitle="No changes recorded" emptySubtitle="Audited operations will appear here.">
      <div className="overflow-x-auto">
        <table data-mobile-rows className="admin-table w-full">
          <thead><tr><th>Time</th><th>Staff</th><th>Action</th><th>Area</th><th>Record</th></tr></thead>
          <tbody>{visible.map(row => <tr key={row.id}>
            <td data-label="Time"><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time></td>
            <td data-label="Staff">{row.actor_email || "—"}</td>
            <td data-label="Action"><span className="audit-action" data-action={row.action}>{actions[row.action] || row.action}</span></td>
            <td data-label="Area" className="capitalize">{row.entity.replaceAll("_", " ")}</td>
            <td data-label="Record">
              {row.entity === "orders" && row.entity_id && row.action !== "delete" ?
                <Link className="inline-flex items-center gap-1 font-mono underline" href={"/admin/orders?open=" + encodeURIComponent(row.entity_id)}>
                  {row.entity_id.slice(0,8)} <ArrowUpRight size={13}/></Link> :
                <span className="font-mono" title={row.entity_id || undefined}>{row.entity_id?.slice(0,8) ?? "Batch"}</span>}
            </td>
          </tr>)}</tbody>
        </table>
      </div>
    </TableShell>
    {(page > 0 || rows.length > SIZE) && <div className="flex items-center justify-end gap-3 text-sm">
      <button className="admin-btn-outline" disabled={loading || !page} onClick={() => setPage(page-1)}><ChevronLeft size={15}/> Previous</button>
      Page {page + 1}
      <button className="admin-btn-outline" disabled={loading || rows.length <= SIZE} onClick={() => setPage(page+1)}>Next <ChevronRight size={15}/></button>
    </div>}
  </div>;
}
