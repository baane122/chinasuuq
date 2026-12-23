"use client";

import { OperationsRail } from "../OperationsRail";

import { StatusBadge } from "@/components/admin/StatusBadge";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
/**
 * Customers list.
 *
 * Two things changed here, both for the operator's core ask ("show me exactly
 * what each customer bought, from which app"):
 *
 *  1. Filters live in the query string (`?q=&type=&city=&from=&to=`) and the
 *     table remembers density + hidden columns per browser. Both are client
 *     side only — apps/web is a static export, so there is no server read of
 *     searchParams. The page therefore renders inside <Suspense>.
 *  2. The row click now opens the shared Customer 360 drawer, which is built
 *     from admin_customers_view / admin_orders_view / admin_order_items_view.
 *     The old panel matched orders to customers by name/phone string, which
 *     silently mixed up everyone who shares a name; the drawer joins on the
 *     real `orders.profile_id`. Staff notes live in public.customer_notes
 *     (staff-only RLS), so they are shared between devices and attributed to
 *     their author, and they are passed to the drawer as its footer.
 *
 * Colours: only the tokens in globals.css (brand/dark/warm scales + the flat
 * success, warning, error, info tokens used as `bg-warning/10`, never
 * `bg-warning-500`).
 */

import { Suspense, useCallback, useMemo, useState } from "react";
import {
  Users, X, MapPin, Save, MessageSquare, Package, DollarSign,
  CalendarDays, Download, Filter, User as UserIcon, RotateCcw, Plus, Power, Pencil,
  LogOut, Loader2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  adminErrorMessage,
  listCustomers,
  createCustomer,
  updateCustomer,
  setCustomerAccess,
  type AdminCustomerRow,
} from "@/lib/admin/supabase-data";
import { motion, AnimatePresence } from "framer-motion";
import { useToast } from "@/components/admin/Toast";
import {
  PageHeader, StatCard, PageGrid, SectionCard, SearchInput, FilterChips,
  TableShell, SkeletonTable, EMPTY_IMAGES, SidePanel, Field,
} from "@/components/admin/ui";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { TableControls } from "@/components/admin/TableControls";
import { useUrlFilters, useDebouncedFilterValue } from "@/components/admin/useUrlFilters";
import { useTablePrefs } from "@/components/admin/useTablePrefs";
import Customer360Drawer from "@/components/admin/Customer360Drawer";
import { useLiveVersion } from "@/lib/admin/live-store";
import { cn, formatDate, formatDateTime, formatUSD } from "@/lib/utils";

/** Module scope: a stable object identity keeps the hook from re-running effects. */
const FILTER_DEFAULTS = { q: "", type: "All", city: "", from: "", to: "" };

const TYPE_OPTIONS = [
  { value: "All", label: "All" },
  { value: "Business", label: "Business" },
  { value: "Individual", label: "Individual" },
];

const CUSTOMER_COLUMNS: { key: string; label: string }[] = [
  { key: "customer", label: "Customer" },
  { key: "contact", label: "Contact" },
  { key: "city", label: "City" },
  { key: "tier", label: "Tier" },
  { key: "orders", label: "Orders" },
  { key: "spent", label: "Spent" },
  { key: "joined", label: "Joined" },
  { key: "notes", label: "Staff notes" },
];

/** listCustomers reads the newest 500 profiles — never claim more than that. */
const LOAD_CAP = 500;

interface CustomerNote {
  id: string;
  text: string;
  author: string;
  /** null for notes written by a since-deleted staff account. */
  authorId: string | null;
  timestamp: string;
  /** True when the signed-in admin may delete this note (own note, or super_admin). */
  deletable: boolean;
}

export default function CustomersPage() {
  // useSearchParams() in a statically prerendered page must be inside a
  // Suspense boundary or the prerenderer bails this route to full CSR.
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-dark-900/[0.06] bg-white shadow-sm">
          <SkeletonTable />
        </div>
      }
    >
      <CustomersPageContent />
    </Suspense>
  );
}

function CustomersPageContent() {
  const { success, error: toastError } = useToast();

  const { values, set, reset, isFiltered } = useUrlFilters(FILTER_DEFAULTS);
  const tablePrefs = useTablePrefs("customers");
  // Only order writes change this roster (customer rows aggregate orders).
  const liveVersion = useLiveVersion(["orders"]);

  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters, all read from the URL
  const typeFilter = values.type;
  const cityFilter = values.city;
  const dateFrom = values.from;
  const dateTo = values.to;
  const [showFilters, setShowFilters] = useState(false);

  // The search box is drafted locally; the URL is written once typing stops.
  const commitSearch = useCallback((v: string) => set("q", v), [set]);
  const [search, setSearch] = useDebouncedFilterValue(values.q, commitSearch);
  const committedSearch = values.q;

  // Selection → Customer 360
  const [selected, setSelected] = useState<{
    id: string;
    name?: string;
    joinedAt?: string | null;
  } | null>(null);

  // Staff notes, read from public.customer_notes. Loaded for the whole roster in
  // one query (it is capped at LOAD_CAP customers) so the table column can show
  // a count per row without a request per row.
  const [notes, setNotes] = useState<Record<string, CustomerNote[]>>({});
  const [notesError, setNotesError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [newNote, setNewNote] = useState("");
  /* Deletion is gated server-side by RLS (own note, or super_admin); mirroring
   * that here only decides whether to show the button. */
  const [viewer, setViewer] = useState<{ id: string | null; isSuperAdmin: boolean }>({ id: null, isSuperAdmin: false });

  const uniqueCities = useMemo(() => {
    const cities = new Set<string>();
    customers.forEach((c) => {
      if (c.city) cities.add(c.city);
    });
    return Array.from(cities).sort();
  }, [customers]);

  /* ── Load ────────────────────────────────────────────────────── */

  const load = useCallback(async (s?: string) => {
    setIsLoading(true);
    setError(null);
    const res = await listCustomers({ search: s });
    if (res.ok) setCustomers(res.customers);
    else setError(res.error || "Failed to load customers");
    setIsLoading(false);
  }, []);

  useLoaderEffect(() => load(committedSearch), [committedSearch, load, liveVersion]);

  /* Notes come from public.customer_notes (staff-only, RLS-gated). Loaded after
   * the roster so the set of customer ids is known. A failed notes read is
   * reported, NOT rendered as "no notes": losing a colleague's note from the
   * view is a data-integrity claim the page must not make. */
  const loadNotes = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    const me = auth?.user?.id ?? null;
    let isSuperAdmin = false;
    if (me) {
      const { data: prof } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", me)
        .maybeSingle();
      isSuperAdmin = (prof as { role?: string } | null)?.role === "super_admin";
    }
    setViewer({ id: me, isSuperAdmin });

    const { data, error: readErr } = await supabase
      .from("customer_notes")
      .select("id, customer_id, body, author_id, created_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (readErr) {
      setNotesError(readErr.message || "Could not load customer notes.");
      setNotes({});
      return;
    }
    setNotesError(null);
    const rows = (data || []) as {
      id: string; customer_id: string; body: string;
      author_id: string | null; created_at: string;
    }[];
    // Resolve author names in one batched read; an unreadable profile falls back
    // to the id prefix rather than hiding the note.
    const authorIds = [...new Set(rows.map((r) => r.author_id).filter(Boolean) as string[])];
    const nameById = new Map<string, string>();
    if (authorIds.length) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", authorIds);
      for (const p of (profs || []) as { id: string; full_name: string | null }[]) {
        if (p.full_name) nameById.set(p.id, p.full_name);
      }
    }
    const map: Record<string, CustomerNote[]> = {};
    for (const r of rows) {
      (map[r.customer_id] ||= []).push({
        id: r.id,
        text: r.body,
        author: r.author_id
          ? nameById.get(r.author_id) || `${r.author_id.slice(0, 8)}…`
          : "deleted staff account",
        authorId: r.author_id,
        timestamp: r.created_at,
        deletable: isSuperAdmin || (!!me && r.author_id === me),
      });
    }
    setNotes(map);
  }, []);

  /* customer_notes is not in the realtime publication, so this reads once and
   * the add/delete handlers keep the local map in step. */
  useLoaderEffect(() => {
    loadNotes();
  }, [loadNotes]);

  /* ── Filtered (client-side refinements over the loaded page) ──── */

  const filtered = useMemo(() => {
    let result = customers;

    if (typeFilter !== "All") {
      result = result.filter((c) =>
        typeFilter === "Business"
          ? c.customer_type === "business"
          : c.customer_type !== "business"
      );
    }
    if (cityFilter) result = result.filter((c) => c.city === cityFilter);
    if (dateFrom) result = result.filter((c) => c.created_at && c.created_at.slice(0, 10) >= dateFrom);
    if (dateTo) result = result.filter((c) => c.created_at && c.created_at.slice(0, 10) <= dateTo);

    return result;
  }, [customers, typeFilter, cityFilter, dateFrom, dateTo]);

  /* ── Headline figures ────────────────────────────────────────── */

  const kpis = useMemo(
    () => ({
      loaded: customers.length,
      capped: customers.length >= LOAD_CAP,
      business: customers.filter((c) => c.customer_type === "business").length,
      individual: customers.filter((c) => c.customer_type !== "business").length,
      totalSpent: customers.reduce((s, c) => s + (Number(c.total_spent) || 0), 0),
      withOrders: customers.filter((c) => (Number(c.total_orders) || 0) > 0).length,
      topCities: (() => {
        const map: Record<string, number> = {};
        customers.forEach((c) => {
          if (c.city) map[c.city] = (map[c.city] || 0) + 1;
        });
        return Object.entries(map)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5);
      })(),
    }),
    [customers]
  );

  /* ── Notes ───────────────────────────────────────────────────── */

  const handleAddNote = async () => {
    if (!selected || !newNote.trim() || savingNote) return;
    setSavingNote(true);
    const body = newNote.trim();
    const { data, error: writeErr } = await supabase
      .from("customer_notes")
      .insert({ customer_id: selected.id, body })
      .select("id, customer_id, body, author_id, created_at")
      .single();
    setSavingNote(false);
    if (writeErr || !data) {
      toastError(
        writeErr?.message
          ? `Could not save the note: ${writeErr.message}`
          : "Could not save the note — the server returned no row."
      );
      return;
    }
    const row = data as { id: string; customer_id: string; body: string; author_id: string | null; created_at: string };
    setNotes((prev) => ({
      ...prev,
      [row.customer_id]: [
        {
          id: row.id,
          text: row.body,
          author: viewer.id && row.author_id === viewer.id ? "You" : row.author_id?.slice(0, 8) || "you",
          authorId: row.author_id,
          timestamp: row.created_at,
          deletable: true,
        },
        ...(prev[row.customer_id] || []),
      ],
    }));
    setNewNote("");
    success("Note saved — visible to every staff member.");
  };

  const handleDeleteNote = async (customerId: string, note: CustomerNote) => {
    const { data, error: delErr } = await supabase
      .from("customer_notes")
      .delete()
      .eq("id", note.id)
      .select("id");
    if (delErr) {
      toastError(`Could not delete the note: ${delErr.message}`);
      return;
    }
    // RLS denial answers 204 with no rows and no error — do not claim a delete
    // that did not happen.
    if (!data || data.length === 0) {
      toastError("That note was not deleted — only its author or a super admin may remove it.");
      return;
    }
    setNotes((prev) => ({
      ...prev,
      [customerId]: (prev[customerId] || []).filter((n) => n.id !== note.id),
    }));
    success("Note deleted");
  };

  const selectedNotes = selected ? notes[selected.id] || [] : [];

  /* ── Export ──────────────────────────────────────────────────── */

  const handleExportCSV = () => {
    const headers = ["Name", "Email", "Phone", "City", "Type", "Tier", "Orders", "Total Spent", "Joined"];
    const rows = filtered.map((c) => [
      c.full_name || "",
      c.email || "",
      c.phone || "",
      c.city || "",
      c.customer_type || "",
      c.tier || "",
      String(c.total_orders || 0),
      String(c.total_spent || 0),
      c.created_at ? formatDate(c.created_at) : "",
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    success(`Exported ${filtered.length} customers`);
  };

  const anyFilter = !!committedSearch || typeFilter !== "All" || !!cityFilter || !!dateFrom || !!dateTo;

  /* ── Customer CRUD (SidePanel) ─────────────────────────────── */

  const [panelOpen, setPanelOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<AdminCustomerRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [accessTarget, setAccessTarget] = useState<AdminCustomerRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  interface CustomerForm {
    /** Account (profiles.id) to attach customer data to. Required on create:
     *  accounts are minted by signup, not by this form. */
    accountId: string;
    full_name: string;
    email: string;
    phone: string;
    city: string;
    customer_type: "business" | "individual";
    business_name: string;
    tier: string;
  }
  const emptyForm: CustomerForm = {
    accountId: "",
    full_name: "",
    email: "",
    phone: "",
    city: "",
    customer_type: "individual",
    business_name: "",
    tier: "",
  };
  const [form, setForm] = useState<CustomerForm>(emptyForm);

  const openCreate = () => {
    setEditingCustomer(null);
    setForm(emptyForm);
    setPanelOpen(true);
  };

  const openEdit = (c: AdminCustomerRow) => {
    setEditingCustomer(c);
    setForm({
      accountId: c.id || "",
      full_name: c.full_name || "",
      email: c.email || "",
      phone: c.phone || "",
      city: c.city || "",
      customer_type: c.customer_type === "business" ? "business" : "individual",
      business_name: c.business_name || "",
      tier: c.tier || "",
    });
    setPanelOpen(true);
  };

  const handleSave = async () => {
    if (!form.full_name.trim() && !form.accountId.trim() && !editingCustomer) {
      toastError("Account ID and name are required");
      return;
    }
    if (!editingCustomer && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(form.accountId.trim())) {
      toastError("That account ID isn't a valid UUID.");
      return;
    }
    setSaving(true);
    try {
      // Only columns that exist live. `email` is not on profiles (it lives in
      // auth.users) and city/customer_type/business_name/tier are on
      // customer_profiles — createCustomer/updateCustomer split them.
      const payload = {
        full_name: form.full_name.trim() || undefined,
        phone: form.phone.trim() || undefined,
        city: form.city.trim() || undefined,
        customer_type: form.customer_type,
        business_name: form.business_name.trim() || undefined,
        tier: form.tier.trim() || undefined,
      };
      let res;
      if (editingCustomer) {
        res = await updateCustomer(editingCustomer.id, payload);
      } else {
        res = await createCustomer(payload, form.accountId.trim());
      }
      if (!res.ok) throw new Error(res.error || "Save failed");
      success(editingCustomer ? "Customer updated" : "Customer created");
      setPanelOpen(false);
      setEditingCustomer(null);
      setForm(emptyForm);
      load(committedSearch);
    } catch (e) {
      toastError(adminErrorMessage(e, "Failed to save customer"));
    } finally {
      setSaving(false);
    }
  };

  /**
   * Sign this account out of every device.
   *
   * The one-device rule means a customer's phone is normally already the only
   * session, so this is the "my phone was stolen" / "they left the company"
   * lever support needs. It is NOT the Delete button: it ends sessions and
   * leaves the account and its history intact.
   */
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const handleRevokeSessions = async (customer: {
    id: string;
    full_name?: string | null;
    email?: string | null;
  }) => {
    if (revokingId) return;
    setRevokingId(customer.id);
    try {
      const { data, error } = await supabase.rpc("admin_revoke_user_sessions", {
        p_user_id: customer.id,
      });
      if (error) throw error;
      const revoked = Number((data as { revoked?: number } | null)?.revoked ?? 0);
      success(
        revoked > 0
          ? `Signed out of ${revoked} session${revoked === 1 ? "" : "s"}.`
          : "That account had no active sessions."
      );
    } catch (e) {
      toastError(
        adminErrorMessage(e, "Could not sign that account out.")
      );
    } finally {
      setRevokingId(null);
    }
  };

  const changeAccess = async () => {
    if (!accessTarget || deleting) return;
    const { id } = accessTarget;
    const active = accessTarget.is_active === false;
    setDeleting(true);
    try {
      const res = await setCustomerAccess(id, active);
      if (!res.ok) throw new Error(res.error || "Account status was not changed");
      success(active ? "Customer reactivated" : "Customer deactivated");
      setAccessTarget(null);
      if (selected?.id === id) setSelected(null);
      load(committedSearch);
    } catch (e) {
      toastError(adminErrorMessage(e, "Failed to update customer access"));
    } finally {
      setDeleting(false);
    }
  };

  /* ── Render ──────────────────────────────────────────────────── */

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Unified Market · Operations"
        title="Customers"
        subtitle="Everyone who buys through ChinaSuuq"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={openCreate} className="admin-btn-primary">
              <Plus className="h-4 w-4" />
              Create Customer
            </button>
            <TableControls columns={CUSTOMER_COLUMNS} prefs={tablePrefs} />
            {isFiltered && (
              <button
                onClick={() => {
                  reset();
                  setSearch("");
                }}
                className="flex items-center gap-1.5 rounded-xl border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100"
                title="Clears every filter and the query string"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset filters
              </button>
            )}
            <button onClick={handleExportCSV} disabled={isLoading || !!error || !filtered.length} className="admin-btn-outline">
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>
        }
      />
      <OperationsRail desk="customers" />


      {/* ── Headline figures ──
          These describe the profiles THIS page loaded (the newest 500 of them),
          and the labels say so. The lifetime customer count is admin_kpis()
          → customers_total on the dashboard; repeating it here over a capped,
          filterable list would put two different "total customers" numbers in
          front of the operator. */}
      <PageGrid className="grid-cols-2 sm:grid-cols-4">
        <StatCard
          label={kpis.capped ? "Loaded (newest 500)" : "Loaded"}
          value={isLoading || error ? "—" : kpis.loaded}
          icon={Users}
          tone="brand"
          delay={0}
        />
        <StatCard label="Business" value={isLoading || error ? "—" : kpis.business} icon={Package} tone="violet" delay={1} />
        <StatCard label="Individual" value={isLoading || error ? "—" : kpis.individual} icon={UserIcon} tone="info" delay={2} />
        <StatCard
          label="Spent (loaded)"
          value={isLoading || error ? "—" : formatUSD(kpis.totalSpent)}
          icon={DollarSign}
          tone="success"
          delay={3}
        />
      </PageGrid>
      {!isLoading && !error && <p className="-mt-3 text-[11px] text-[var(--admin-text-muted)]">
        {kpis.withOrders} of these {kpis.loaded} profiles have at least one recorded order.{" "}
        {kpis.capped
          ? "The list is capped at the newest 500 profiles, so counts and totals below cover those rows only."
          : "Counts and totals cover every loaded profile."}
      </p>}

      {/* ── Top Cities ── */}
      {!isLoading && !error && kpis.topCities.length > 0 && (
        <SectionCard title="Top Cities" subtitle="Where your customers are — tap to filter">
          <div className="flex flex-wrap gap-2">
            {kpis.topCities.map(([city, count]) => (
              <button
                key={city}
                onClick={() => set("city", cityFilter === city ? "" : city)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all",
                  cityFilter === city
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "border-dark-900/[0.06] bg-warm-100 text-dark-600 hover:border-brand-300"
                )}
              >
                <MapPin className="h-3 w-3" />
                {city}
                <span className="text-dark-900/40">({count})</span>
              </button>
            ))}
          </div>
        </SectionCard>
      )}

      {/* ── Search + Filters ── */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search name, phone or city"
            className="min-w-0 flex-[1_1_250px] max-w-md"
          />
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
              showFilters || cityFilter || dateFrom || dateTo
                ? "border-brand-500 bg-brand-50 text-brand-700"
                : "border-dark-900/[0.06] bg-white text-dark-500 hover:bg-warm-100"
            )}
          >
            <Filter className="h-4 w-4" />
            Filters
          </button>
          <span className="text-xs text-dark-900/40">
            {filtered.length} {filtered.length === 1 ? "customer" : "customers"}
          </span>
        </div>

        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap items-end gap-4 rounded-xl border border-dark-900/[0.06] bg-white p-4 shadow-sm">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-dark-400">City</label>
                  <select
                    value={cityFilter}
                    onChange={(e) => set("city", e.target.value)}
                    className="h-9 rounded-lg border border-dark-900/10 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none"
                  >
                    <option value="">All cities</option>
                    {uniqueCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-dark-400">Registered After</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => set("from", e.target.value)}
                    className="h-9 rounded-lg border border-dark-900/10 px-3 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-dark-400">Registered Before</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => set("to", e.target.value)}
                    className="h-9 rounded-lg border border-dark-900/10 px-3 text-sm focus:border-brand-500 focus:outline-none"
                  />
                </div>
                {(cityFilter || dateFrom || dateTo) && (
                  <button
                    onClick={() => {
                      set("city", "");
                      set("from", "");
                      set("to", "");
                    }}
                    className="rounded-lg bg-dark-50 px-3 py-1.5 text-xs font-medium text-dark-500 hover:bg-dark-100"
                  >
                    Clear all
                  </button>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <FilterChips<string>
          options={TYPE_OPTIONS}
          value={typeFilter}
          onChange={(v) => set("type", v)}
        />
      </div>

      {/* ── Table ── */}
      <TableShell
        isLoading={isLoading}
        error={error}
        errorRetry={() => load(committedSearch)}
        hasData={filtered.length > 0}
        filtered={anyFilter}
        emptyImage={EMPTY_IMAGES.customers}
        emptyTitle="No customers yet"
        emptySubtitle="Customer profiles appear here after the first order."
      >
        <div className="overflow-hidden rounded-2xl border border-dark-900/[0.06] bg-white">
          <table data-mobile-rows
            className={cn(
              "admin-table min-w-full w-full",
              tablePrefs.className,
              tablePrefs.tableClassName
            )}
          >
            <thead>
              <tr>
                <th>Customer</th>
                {!tablePrefs.isHidden("contact") && <th>Contact</th>}
                {!tablePrefs.isHidden("city") && <th className="hidden md:table-cell">City</th>}
                {!tablePrefs.isHidden("tier") && <th>Tier</th>}
                {!tablePrefs.isHidden("orders") && <th className="hidden md:table-cell">Orders</th>}
                {!tablePrefs.isHidden("spent") && <th className="hidden md:table-cell">Spent</th>}
                {!tablePrefs.isHidden("joined") && <th className="hidden lg:table-cell">Joined</th>}
                {!tablePrefs.isHidden("notes") && (
                  <th
                    className="hidden lg:table-cell"
                    title="Internal notes from all staff, stored in the database. Customers never see them."
                  >
                    Staff notes
                  </th>
                )}
                <th className="w-16"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-900/[0.04]">
              {filtered.map((c) => (
                <tr
                  key={c.id}
                  onClick={() =>
                    setSelected({
                      id: c.id,
                      name: c.full_name || c.email || undefined,
                      joinedAt: c.created_at || null,
                    })
                  }
                  className="cursor-pointer transition hover:bg-dark-50/30"
                >
                  <td data-label="Customer">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-sm font-semibold text-brand-600">
                        {(c.full_name || c.email || "?").slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-dark-900">
                          {c.full_name || c.email || "—"}
                        </p>
                        {c.is_active === false && <StatusBadge status="inactive" />}
                        {c.business_name ? (
                          <p className="truncate text-xs text-dark-900/45">{c.business_name}</p>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  {!tablePrefs.isHidden("contact") && (
                    <td data-label="Contact">
                      <p className="max-w-[180px] truncate text-dark-900/70">{c.email || "—"}</p>
                      <p className="text-xs text-dark-900/45">{c.phone || "—"}</p>
                    </td>
                  )}
                  {!tablePrefs.isHidden("city") && (
                    <td data-label="City" className="hidden text-xs text-dark-600 md:table-cell">
                      {c.city || "—"}
                    </td>
                  )}
                  {!tablePrefs.isHidden("tier") && (
                    <td data-label="Tier">
                      {c.tier ? (
                        <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-bold uppercase text-warning">
                          {c.tier}
                        </span>
                      ) : (
                        <span className="text-xs text-dark-900/40">—</span>
                      )}
                    </td>
                  )}
                  {!tablePrefs.isHidden("orders") && (
                    <td data-label="Orders" className="hidden font-semibold md:table-cell">
                      {c.total_orders || 0}
                    </td>
                  )}
                  {!tablePrefs.isHidden("spent") && (
                    <td data-label="Spent" className="hidden font-semibold text-success md:table-cell">
                      {formatUSD(Number(c.total_spent) || 0)}
                    </td>
                  )}
                  {!tablePrefs.isHidden("joined") && (
                    <td data-label="Joined" className="hidden text-xs text-dark-900/50 lg:table-cell">
                      {c.created_at ? formatDate(c.created_at) : "—"}
                    </td>
                  )}
                  {!tablePrefs.isHidden("notes") && (
                    <td data-label="Staff notes" className="hidden lg:table-cell">
                      {(notes[c.id]?.length ?? 0) > 0 ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-700"
                          title="Shared with staff on this account."
                        >
                          <MessageSquare className="h-3 w-3" />
                          {notes[c.id].length}
                        </span>
                      ) : (
                        <span className="text-xs text-dark-300">—</span>
                      )}
                    </td>
                  )}
                  <td data-label="Actions" className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => openEdit(c)}
                        className="rounded-lg p-1.5 text-dark-400 transition-colors hover:bg-brand-500/10 hover:text-brand-600"
                        title="Edit customer"
                        aria-label={`Edit ${c.full_name || c.email}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleRevokeSessions(c)}
                        disabled={revokingId === c.id}
                        className="rounded-lg p-1.5 text-dark-400 transition-colors hover:bg-brand-500/10 hover:text-brand-600 disabled:opacity-40"
                        title="Sign out of all devices"
                        aria-label={`Sign ${c.full_name || c.email} out of all devices`}
                      >
                        <LogOut className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setAccessTarget(c)}
                        className="rounded-lg p-1.5 text-dark-400 transition-colors hover:bg-error/10 hover:text-error"
                        title={c.is_active === false ? "Reactivate customer" : "Deactivate customer"}
                        aria-label={`${c.is_active === false ? "Reactivate" : "Deactivate"} ${c.full_name || c.email}`}
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </TableShell>

      {/* ── Customer 360 ── */}
      <AnimatePresence>
        {selected && (
          <Customer360Drawer
            customerId={selected.id}
            fallbackName={selected.name}
            onClose={() => setSelected(null)}
            footer={
              <div className="space-y-3 border-t border-dark-900/[0.06] pt-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-dark-900/40">
                  Staff notes
                </p>
                <p className="text-[11px] text-dark-900/40">
                  Stored in the database and visible to every staff member. Customers
                  never see these notes.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !savingNote) handleAddNote();
                    }}
                    placeholder="Add a note…"
                    className="admin-input flex-1 text-xs"
                  />
                  <button
                    onClick={handleAddNote}
                    disabled={!newNote.trim() || savingNote}
                    className="admin-btn-primary h-10 px-3"
                    aria-label="Save note"
                  >
                    {savingNote ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  </button>
                </div>
                {notesError && (
                  <p className="rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-400">
                    Notes could not be read: {notesError} — this is a failed read, not an empty
                    history.
                  </p>
                )}
                {selectedNotes.length === 0 ? (
                  <p className="text-xs italic text-dark-900/30">
                    {notesError ? "Notes unavailable" : "No notes yet"}
                  </p>
                ) : (
                  <div className="max-h-40 space-y-2 overflow-y-auto">
                    {selectedNotes.map((note) => (
                      <div key={note.id} className="group relative rounded-lg bg-white px-3 py-2">
                        <p className="whitespace-pre-wrap text-xs text-dark-700">{note.text}</p>
                        <p className="mt-1 text-[10px] text-dark-900/40">
                          {note.author} · {formatDateTime(note.timestamp)}
                        </p>
                        {/* RLS is the real gate; this only hides a button that would
                            be refused. */}
                        {note.deletable && (
                          <button
                            onClick={() => handleDeleteNote(selected.id, note)}
                            className="absolute right-2 top-2 rounded p-0.5 text-dark-300 opacity-0 transition-all hover:text-error group-hover:opacity-100"
                            aria-label="Delete note"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-dark-900/40">
                  <CalendarDays className="mr-1 inline h-3 w-3" />
                  Joined {selected.joinedAt ? formatDate(selected.joinedAt) : "—"}
                </p>
              </div>
            }
          />
        )}
      </AnimatePresence>

      {/* ── Create / Edit Customer Panel ── */}
      <SidePanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        title={editingCustomer ? "Edit Customer" : "Create Customer"}
        subtitle={editingCustomer ? `Editing ${editingCustomer.full_name || editingCustomer.email}` : "Add a new customer profile"}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setPanelOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button onClick={handleSave} disabled={saving} className="admin-btn-primary">
              {saving ? "Saving…" : editingCustomer ? "Save Changes" : "Create Customer"}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {!editingCustomer && (
            <Field label="Account ID" required>
              <input
                value={form.accountId}
                onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                placeholder="Paste the customer's account UUID"
                className="admin-input font-mono text-xs"
              />
              <p className="mt-1 text-[11px] text-dark-900/45">
                Accounts are created when the person signs up. Paste the account
                ID from Supabase → Authentication → Users to attach customer data.
              </p>
            </Field>
          )}
          <Field label="Full Name" required>
            <input
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="e.g. Ahmed Ali"
              className="admin-input"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Email">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="ahmed@example.com"
                className="admin-input"
                readOnly={!editingCustomer}
              />
            </Field>
            <Field label="Phone">
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+252 …"
                className="admin-input"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="City">
              <input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Mogadishu"
                className="admin-input"
              />
            </Field>
            <Field label="Tier">
              <select
                value={form.tier}
                onChange={(e) => setForm({ ...form, tier: e.target.value })}
                className="admin-input"
              >
                <option value="">— None —</option>
                <option value="Bronze">Bronze</option>
                <option value="Silver">Silver</option>
                <option value="Gold">Gold</option>
                <option value="VIP">VIP</option>
              </select>
            </Field>
          </div>

          <Field label="Customer Type">
            <div className="flex gap-4">
              {(["individual", "business"] as const).map((t) => (
                <label key={t} className="flex cursor-pointer items-center gap-2 text-sm text-dark-700">
                  <input
                    type="radio"
                    name="customer_type"
                    value={t}
                    checked={form.customer_type === t}
                    onChange={(e) => setForm({ ...form, customer_type: e.target.value as typeof t })}
                    className="h-4 w-4 accent-brand-500"
                  />
                  {t === "business" ? "Business" : "Individual"}
                </label>
              ))}
            </div>
          </Field>

          {form.customer_type === "business" && (
            <Field label="Business Name">
              <input
                value={form.business_name}
                onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                placeholder="Company or trade name"
                className="admin-input"
              />
            </Field>
          )}
        </div>
      </SidePanel>

      {/* ── Delete confirmation ── */}
      <ConfirmDialog
        open={!!accessTarget}
        title={accessTarget?.is_active === false ? "Restore customer access?" : "Deactivate customer?"}
        message={`${accessTarget?.full_name || accessTarget?.phone || "The customer"} will ${accessTarget?.is_active === false ? "regain" : "lose"} account access. Order history stays in the directory.`}
        onCancel={() => setAccessTarget(null)}
        onConfirm={changeAccess}
        confirmText={accessTarget?.is_active === false ? "Reactivate" : "Deactivate"}
        loading={deleting}
        danger={accessTarget?.is_active !== false}
      />
    </div>
  );
}
