"use client";

import { OperationsRail } from "../OperationsRail";

import { automaticFeeUsd } from "@/lib/admin/order-profit";
import { FeePreview } from "@/components/admin/FeePreview";
import { RecordPicker } from "@/components/admin/RecordPicker";

import { mutate } from "@/lib/admin/mutations";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage } from "@/lib/admin/supabase-data";
import { cn, formatCNY, formatUSD, formatDate } from "@/lib/utils";
import { BadgeDollarSign, Loader2, Plus, Pencil, Trash2, Copy, Send } from "lucide-react";
import {
  PageHeader,
  PageGrid,
  StatCard,
  SearchInput,
  TableShell,
  SidePanel,
  EMPTY_IMAGES,
} from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { RowCapNotice } from "@/components/admin/RowCapNotice";
import { RowWindowBar } from "@/components/admin/RowWindowBar";
import { useRowWindow } from "@/lib/admin/useRowWindow";
import FormInput from "@/components/admin/FormInput";
import { fxRatesUnavailableMessage, normalizeCnyPerUsd, roundCents, usdFromCny, useFx } from "@/lib/fx";

interface QuoteRow {
  id: string;
  /** Nullable: a quote raised from the Sourcing page can carry no request row. */
  request_id: string | null;
  /** NOT NULL: every quote belongs to exactly one customer profile. */
  user_id: string;
  /** NOT NULL and UNIQUE: human-facing quote number (QT-YYYYMMDD-XXXX). */
  reference: string;
  total_cny: number;
  total_usd: number;
  /** CNY per 1 USD that priced this quote: USD = total_cny ÷ exchange_rate. */
  exchange_rate: number;
  /** Live column is `service_fee`; there is no `fees` column (42703). */
  service_fee: number;
  freight_estimate: number;
  discount: number;
  /** Deposit share of the total, 0–100. Defaults to 50 in the database. */
  deposit_percent: number;
  /** NOT NULL: a quote with no expiry can never be marked expired. */
  valid_until: string;
  status: "draft" | "sent" | "approved" | "rejected" | "expired";
  created_at?: string;
}

const QUOTE_STATUSES = ["draft", "sent", "approved", "rejected", "expired"] as const;

/* Aligned with the shared StatusBadge palette */
const statusColors: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-blue-50 text-blue-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
  expired: "bg-gray-100 text-gray-500",
};

const EMPTY_FORM = {
  user_id: "",
  request_id: "",
  total_cny: "",
  service_fee: "",
  freight_estimate: "",
  discount: "",
  deposit_percent: "50",
  valid_until: "",
};

/** Default validity for a new quote: 14 days, matching the Sourcing drawer. */
const defaultValidUntil = () =>
  new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* QT-YYYYMMDD-XXXX — same shape the Sourcing drawer issues. */
const QUOTE_REF_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeQuoteReference(): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => QUOTE_REF_CHARS[b % QUOTE_REF_CHARS.length]).join("");
  return `QT-${ymd}-${suffix}`;
}

/** `valid_until` is TIMESTAMPTZ NOT NULL; a date input is stored at end of day UTC. */
const toIsoEndOfDay = (date: string) =>
  date ? new Date(`${date}T23:59:59.000Z`).toISOString() : "";

const isUuid = (v: string) => UUID_RE.test(v.trim());

/** Rounded to 4 places so a stored rate is readable and still exact enough. */
const roundRate = (n: number) => Math.round(n * 10000) / 10000;

/** Deposit share is stored as 0–100; NaN falls back to the column default. */
const clampPercent = (n: number) =>
  Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;

/* Legacy rows were inserted with exchange_rate 0, which prices nothing; they
 * render as "—" rather than as a rate of zero. */
const storedRate = (raw: number | string | null | undefined): number | null => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export default function QuotesPage() {
  const { toast } = useToast();
  const fx = useFx();
  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Create panel
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [creating, setCreating] = useState(false);

  // Edit panel
  const [editOpen, setEditOpen] = useState(false);
  const [editQuote, setEditQuote] = useState<QuoteRow | null>(null);
  const [editForm, setEditForm] = useState({ ...EMPTY_FORM });
  const [savingEdit, setSavingEdit] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);

  // Delete
  const [deleteQuote, setDeleteQuote] = useState<QuoteRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Set when a fetch returned a full 1000-row page — the read cap hides older rows.
  const [rowCapHit, setRowCapHit] = useState(false);

  const fetchQuotes = async () => {
    try {
      setIsLoading(true);
      setError(null);
      /* Explicit projection, not `select("*")`.
       *
       * WHY: `quotes` carries 19 columns including a `customer_notes` free-text
       * body and internal margin/approval bookkeeping this screen never renders.
       * At the 1000-row read cap those unused columns are pure transfer weight on
       * every load, and they are the ones most likely to be long. Every field
       * listed here is one the table, the KPIs, the CSV export or the edit form
       * actually reads (interface QuoteRow above is the contract), so narrowing
       * cannot blank a column.
       *
       * `.*` drift note: a view's output columns are atomic, but this is a base
       * table, so naming them is also what makes a schema change fail loudly here
       * instead of silently shipping `undefined` into a cell. */
      const { data, error: fetchError } = await supabase
        .from("quotes")
        .select("id, request_id, user_id, reference, total_cny, total_usd, exchange_rate, service_fee, freight_estimate, discount, deposit_percent, valid_until, status, created_at")
        .order("created_at", { ascending: false })
        .limit(1000);

      if (fetchError) throw fetchError;
      const rows = (data as QuoteRow[]) || [];
      setQuotes(rows);
      setRowCapHit(rows.length >= 1000);
    } catch (err) {
      setError(adminErrorMessage(err, "Failed to load quotes"));
    } finally {
      setIsLoading(false);
    }
  };

  useLoaderEffect(() => fetchQuotes(), []);

  /* request_id is nullable — a quote raised from the Sourcing page has none — so
   * every string in this filter is read through text(), never .toLowerCase(). */
  const filteredQuotes = quotes.filter((q) => {
    if (search === "") return true;
    const needle = search.toLowerCase();
    return (
      (q.reference ?? "").toLowerCase().includes(needle) ||
      (q.request_id ?? "").toLowerCase().includes(needle) ||
      (q.user_id ?? "").toLowerCase().includes(needle)
    );
  });

  /* The quote screen READS the rate — it does not choose one. Settings →
   * Currency owns the single live CNY→USD pair, so the USD total is always
   * total_cny ÷ that rate and the stored exchange_rate is that same number.
   * The old manual-USD box reverse-engineered a rate from typed totals, which
   * made this page a second rate editor; it also used to re-save the rate on
   * every quote save, which could overwrite the owner's number with a cached
   * default if the table was momentarily unreadable. Both are gone: a rate that
   * did not come from an active DB row (or that fails the plausibility band)
   * blocks the save — nothing is ever priced at a number nobody saw. */
  const liveRate = fx.fromLiveRow ? normalizeCnyPerUsd(fx.cnyPerUsd) : null;
  const saveRate = liveRate === null ? null : roundRate(liveRate);

  const priceFromForm = (cnyText: string) => {
    const totalCny = Number(cnyText) || 0;
    const totalUsd = saveRate === null ? 0 : roundCents(usdFromCny(totalCny, saveRate));
    return { totalCny, totalUsd };
  };

  const blockedByRate = () => {
    toast("error", fxRatesUnavailableMessage);
  };

  /* A quote row is NOT NULL on user_id, reference and valid_until. The page used
   * to send none of those (and a free-text "request_id" that is a UUID FK), so
   * every create died on 23502 / 22P02. Validate the same things Postgres does,
   * before the round trip, so the operator gets a sentence instead of a code. */
  const validateQuoteForm = (f: typeof EMPTY_FORM, opts: { requireUser: boolean }) => {
    if (opts.requireUser && !isUuid(f.user_id)) {
      return "Select a customer to receive this quote.";
    }
    if (f.user_id.trim() !== "" && !isUuid(f.user_id)) {
      return "Customer account ID must be a UUID.";
    }
    const requestId = f.request_id.trim();
    if (requestId !== "" && !isUuid(requestId)) {
      return "Request ID must be the UUID of a sourcing request — leave it blank for a standalone quote.";
    }
    const cny = Number(f.total_cny);
    if (!Number.isFinite(cny) || cny <= 0) {
      return "Total CNY must be a number greater than zero.";
    }
    if ([f.service_fee, f.freight_estimate, f.discount].some(value => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      return "Fees, freight and discounts must be non-negative numbers.";
    }
    const deposit = Number(f.deposit_percent);
    if (!Number.isFinite(deposit) || deposit < 0 || deposit > 100) {
      return "Deposit % must be between 0 and 100.";
    }
    if (!f.valid_until.trim()) {
      return "Valid Until is required — a quote with no expiry can never expire.";
    }
    if (Number.isNaN(Date.parse(f.valid_until))) {
      return "Valid Until must be a real date (YYYY-MM-DD).";
    }
    return null;
  };

  /** Shared body → row mapping for create and edit. */
  const quoteRowFromForm = (f: typeof EMPTY_FORM, rate: number) => {
    const totalCny = Number(f.total_cny) || 0;
    const totalUsd = roundCents(usdFromCny(totalCny, rate));
    return {
      request_id: f.request_id.trim() || null,
      total_cny: totalCny,
      total_usd: totalUsd,
      exchange_rate: rate,
      service_fee: f.service_fee === "" ? automaticFeeUsd(totalUsd) : Number(f.service_fee),
      freight_estimate: Number(f.freight_estimate) || 0,
      discount: Number(f.discount) || 0,
      deposit_percent: clampPercent(Number(f.deposit_percent)),
      valid_until: toIsoEndOfDay(f.valid_until),
    };
  };

  const handleCreate = async () => {
    const invalid = validateQuoteForm(form, { requireUser: true });
    if (invalid) {
      toast("error", invalid);
      return;
    }
    if (saveRate === null) {
      blockedByRate();
      return;
    }
    try {
      setCreating(true);
      const { error: insertError } = await supabase
        .from("quotes")
        .insert({
          ...quoteRowFromForm(form, saveRate),
          user_id: form.user_id.trim(),
          reference: makeQuoteReference(),
          status: "draft" as const,
        });
      if (insertError) throw insertError;
      toast("success", "Quote created successfully");
      setCreateOpen(false);
      setForm({ ...EMPTY_FORM });
      fetchQuotes();
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to create quote"));
    } finally {
      setCreating(false);
    }
  };

  /* Only a draft can be re-priced. Once a quote has been sent or approved, its
   * total is what the customer saw and agreed to, so editing the CNY amount at
   * today's rate would silently change a number somebody already accepted. */
  const openEdit = (q: QuoteRow) => {
    if (q.status !== "draft") {
      toast(
        "error",
        `This quote is ${q.status}, so its total is locked. Duplicate it as a new draft to re-price at today's rate.`
      );
      return;
    }
    setEditQuote(q);
    setEditForm({
      user_id: q.user_id ?? "",
      request_id: q.request_id ?? "",
      total_cny: String(q.total_cny ?? ""),
      service_fee: String(q.service_fee ?? ""),
      freight_estimate: String(q.freight_estimate ?? ""),
      discount: String(q.discount ?? ""),
      deposit_percent: String(q.deposit_percent ?? "50"),
      valid_until: q.valid_until ? q.valid_until.slice(0, 10) : "",
    });
    setEditOpen(true);
  };

  const handleEdit = async () => {
    if (!editQuote) return;
    if (editQuote.status !== "draft") {
      toast("error", "This quote is no longer a draft — its total was already sent to the customer, so it can't be re-priced here.");
      return;
    }
    const invalid = validateQuoteForm(editForm, { requireUser: false });
    if (invalid) {
      toast("error", invalid);
      return;
    }
    if (saveRate === null) {
      blockedByRate();
      return;
    }
    try {
      setSavingEdit(true);
      const row = quoteRowFromForm(editForm, saveRate);
      const { data: updated, error: updateError } = await supabase
        .from("quotes")
        .update(
          isUuid(editForm.user_id) && editForm.user_id.trim() !== editQuote.user_id
            ? { ...row, user_id: editForm.user_id.trim() }
            : row
        )
        .eq("id", editQuote.id)
        .eq("status", "draft")
        .select("id");
      if (updateError) throw updateError;
      // RLS denial returns 204 / 0 rows with NO error — an unchecked update would
      // report a saved quote that was never written.
      if (!updated || updated.length === 0) {
        throw new Error("The server changed no rows — this quote was not updated. It may have been deleted, or your role cannot edit it.");
      }
      toast("success", "Quote updated successfully");
      setEditOpen(false);
      fetchQuotes();
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to update quote"));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleStatusChange = async (quote: QuoteRow, status: QuoteRow["status"]) => {
    if (quote.status === status) return;
    try {
      setUpdatingStatus(quote.id);
      await mutate("quotes", { op: "update", id: quote.id, payload: { status } });
      toast("success", `Status updated to ${status}`);
      setQuotes((prev) =>
        prev.map((q) => (q.id === quote.id ? { ...q, status } : q))
      );
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to update status"));
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteQuote) return;
    try {
      setDeleting(true);
      await mutate("quotes", { op: "delete", id: deleteQuote.id });
      toast("success", "Quote deleted");
      setDeleteQuote(null);
      setQuotes((prev) => prev.filter((q) => q.id !== deleteQuote.id));
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to delete quote"));
    } finally {
      setDeleting(false);
    }
  };

  const totalQuotes = quotes.length;
  const sentCount = quotes.filter((q) => q.status === "sent").length;

  /* Live previews for the two panels: the same priceFromForm the save uses, so
   * what is displayed is exactly what is stored. */
  const createPreview = priceFromForm(form.total_cny);
  const editPreview = priceFromForm(editForm.total_cny);

  const usdBox = (label: string, amount: number) => (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-dark-700">{label}</span>
      <p className="w-full rounded-xl border border-dark-200 bg-dark-50 px-3.5 py-2.5 text-sm text-dark-900 tabular-nums">
        {saveRate === null ? "—" : formatUSD(amount)}
      </p>
    </div>
  );
  /* Renders one window of rows; KPIs and the CSV export keep reading the
   * full `filteredQuotes` list, so nothing they report changes. */
  const rowWindow = useRowWindow(filteredQuotes);


  const rateHint = (
    <>
      {saveRate === null ? (
        <span className="text-warning">
          No live CNY→USD rate could be read. Open Settings → Currency and confirm the rate before saving —
          an unpriced quote is never written.
        </span>
      ) : (
        <>
          USD = CNY ÷ {saveRate} (1 CNY = ${(1 / saveRate).toFixed(4)}), the live rate from Settings →
          Currency. The quote only reads it, never edits it, and it is saved on the row as{" "}
          <span className="font-mono">exchange_rate</span>, so a later rate change cannot rewrite what the
          customer was quoted.
        </>
      )}
    </>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Unified Market · Operations"
        title="Quotes"
        subtitle="Price quotes issued to customers"
        actions={
          <button
            onClick={() => {
              setForm({ ...EMPTY_FORM, valid_until: defaultValidUntil() });
              setCreateOpen(true);
            }}
            className="admin-btn-primary"
          >
            <Plus className="h-4 w-4" />
            New Quote
          </button>
        }
      />
      <OperationsRail desk="quotes" />


      {rowCapHit && <RowCapNotice noun="quotes" />}

      {!isLoading && !error && (
        <PageGrid>
          <StatCard
            label="Total Quotes"
            value={totalQuotes}
            icon={BadgeDollarSign}
            tone="brand"
            delay={0}
          />
          <StatCard label="Sent" value={sentCount} icon={Send} tone="info" delay={1} />
        </PageGrid>
      )}

      <div className="space-y-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by quote reference, request or customer…"
          className="w-full sm:max-w-sm"
        />

        <TableShell
          isLoading={isLoading}
          error={error}
          hasData={filteredQuotes.length > 0}
          filtered={search !== ""}
          emptyImage={EMPTY_IMAGES.generic}
          emptyTitle="No quotes yet"
          emptySubtitle="Create a quote from a sourcing request to get started."
          emptyAction={
            <button
              onClick={() => {
                setForm({ ...EMPTY_FORM, valid_until: defaultValidUntil() });
                setCreateOpen(true);
              }}
              className="admin-btn-primary"
            >
              <Plus className="h-4 w-4" />
              New Quote
            </button>
          }
          errorRetry={fetchQuotes}
        >
          <div className="overflow-hidden rounded-2xl border border-dark-900/[0.06] bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table data-mobile-rows className="admin-table w-full">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Customer</th>
                    <th>Goods (CNY)</th>
                    <th>Goods (USD)</th>
                    <th>Rate</th>
                    <th>Fees</th>
                    <th>Freight</th>
                    <th>Valid Until</th>
                    <th>Status</th>
                    <th className="text-right!">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rowWindow.visible.map((quote) => (
                    <tr key={quote.id}>
                      <td data-label="Reference">
                        <span className="font-mono text-[13px] font-semibold text-brand-600">
                          {quote.reference ?? "—"}
                        </span>
                        {quote.request_id && (
                          <p className="mt-0.5 font-mono text-[10px] text-dark-900/35">
                            req {quote.request_id.slice(0, 8)}
                          </p>
                        )}
                      </td>
                      <td data-label="Customer">
                        <span className="font-mono text-[11px] text-dark-500">
                          {quote.user_id ? quote.user_id.slice(0, 8) : "—"}
                        </span>
                      </td>
                      <td data-label="Goods (CNY)">
                        <span className="text-dark-600">{formatCNY(Number(quote.total_cny) || 0)}</span>
                      </td>
                      <td data-label="Goods (USD)">
                        <span className="font-semibold text-dark-900">
                          {formatUSD(Number(quote.total_usd) || 0)}
                        </span>
                      </td>
                      <td data-label="Rate">
                        {(() => {
                          const rate = storedRate(quote.exchange_rate);
                          return rate === null ? (
                            <span
                              className="inline-flex items-center rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning"
                              title="This quote was saved before the rate was recorded, so its USD total cannot be re-derived. Re-save it from the edit panel to pin today's rate."
                            >
                              rate not recorded
                            </span>
                          ) : (
                            <span
                              className="text-dark-500 tabular-nums"
                              title={`${rate} CNY per 1 USD — USD = CNY ÷ ${rate}`}
                            >
                              {rate} · 1 CNY = ${(1 / rate).toFixed(4)}
                            </span>
                          );
                        })()}
                      </td>
                      <td data-label="Fees">
                        <span className="text-dark-600">{formatUSD(Number(quote.service_fee) || 0)}</span>
                      </td>
                      <td data-label="Freight">
                        <span className="text-dark-600">
                          {formatUSD(Number(quote.freight_estimate) || 0)}
                        </span>
                      </td>
                      <td data-label="Valid Until">
                        <span className="text-dark-900/45">
                          {quote.valid_until ? formatDate(quote.valid_until) : "—"}
                        </span>
                      </td>
                      <td data-label="Status">
                        <select aria-label={`Quote status ${quote.reference || quote.id}`}
                          value={quote.status}
                          disabled={updatingStatus === quote.id}
                          onChange={(e) =>
                            handleStatusChange(quote, e.target.value as QuoteRow["status"])
                          }
                          className={cn(
                            "cursor-pointer rounded-full border-0 px-2.5 py-1 text-xs font-medium capitalize focus:outline-none focus:ring-2 focus:ring-brand-500/40 disabled:opacity-50",
                            statusColors[quote.status] || "bg-dark-50 text-dark-500"
                          )}
                        >
                          {QUOTE_STATUSES.map((s) => (
                            <option key={s} value={s} className="bg-white text-dark-900">
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td data-label="Actions" className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button aria-label="Duplicate quote" title="Copy to new draft at the current rate"
                            className="admin-icon-btn" onClick={() => {
                              setForm({
                                ...EMPTY_FORM, user_id: quote.user_id ?? "", request_id: quote.request_id ?? "",
                                total_cny: String(quote.total_cny ?? ""),
                                freight_estimate: String(quote.freight_estimate ?? ""), discount: String(quote.discount ?? ""),
                                deposit_percent: String(quote.deposit_percent ?? 50), valid_until: defaultValidUntil(),
                              });
                              setCreateOpen(true);
                            }}>
                            <Copy size={16} />
                          </button>
                          <button
                            disabled={quote.status !== "draft"}
                            title={quote.status === "draft" ? "Edit draft" : "Duplicate to reprice this quote"}
                            onClick={() => openEdit(quote)}
                            className="rounded-lg p-1.5 text-dark-900/40 transition-all hover:bg-dark-900/5 hover:text-brand-600"
                            aria-label="Edit quote"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => setDeleteQuote(quote)}
                            className="rounded-lg p-1.5 text-dark-900/40 transition-all hover:bg-error/10 hover:text-error"
                            aria-label="Delete quote"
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
            <RowWindowBar win={rowWindow} noun="quotes" />
            {filteredQuotes.length > 0 && (
              <div className="border-t border-dark-900/[0.06] px-4 py-2.5 text-xs text-dark-900/40">
                {filteredQuotes.length} of {quotes.length} quotes match
              </div>
            )}
          </div>
        </TableShell>
      </div>

      {/* Create panel */}
      <SidePanel
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Quote"
        subtitle="Create a draft quote for a customer"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setCreateOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button type="button" onClick={handleCreate} disabled={creating} className="admin-btn-primary">
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Create Quote
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <RecordPicker kind="customer" required value={form.user_id} onChange={v => setForm(f => ({ ...f, user_id: v }))} />
          <FormInput
            label="Request ID (optional)"
            name="request_id"
            value={form.request_id}
            onChange={(v) => setForm((f) => ({ ...f, request_id: v }))}
            placeholder="Sourcing request UUID — leave blank for a standalone quote"
          />
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Goods (CNY)"
              name="total_cny"
              type="number"
              step={0.01}
              min={0}
              value={form.total_cny}
              onChange={(v) => setForm((f) => ({ ...f, total_cny: v }))}
              placeholder="0.00"
              required
            />
            {usdBox("Goods (USD)", createPreview.totalUsd)}
          </div>
          <p className="-mt-2 text-[11px] text-dark-900/45 tabular-nums">{rateHint}</p>
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Service fee (USD)"
              name="service_fee"
              type="number"
              step={0.01}
              min={0}
              value={form.service_fee}
              onChange={(v) => setForm((f) => ({ ...f, service_fee: v }))}
              placeholder="Auto"
            />
            <FormInput
              label="Freight Estimate"
              name="freight_estimate"
              type="number"
              step={0.01}
              min={0}
              value={form.freight_estimate}
              onChange={(v) => setForm((f) => ({ ...f, freight_estimate: v }))}
              placeholder="0.00"
            />
          </div>
          <FeePreview goods={createPreview.totalUsd} manual={form.service_fee}
            reset={() => setForm(f => ({ ...f, service_fee: "" }))} />
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Discount"
              name="discount"
              type="number"
              step={0.01}
              min={0}
              value={form.discount}
              onChange={(v) => setForm((f) => ({ ...f, discount: v }))}
              placeholder="0.00"
            />
            <FormInput
              label="Deposit %"
              name="deposit_percent"
              type="number"
              step={1}
              min={0}
              value={form.deposit_percent}
              onChange={(v) => setForm((f) => ({ ...f, deposit_percent: v }))}
              placeholder="50"
            />
          </div>
          <FormInput
            label="Valid Until"
            name="valid_until"
            type="date"
            value={form.valid_until}
            onChange={(v) => setForm((f) => ({ ...f, valid_until: v }))}
            required
          />
        </div>
      </SidePanel>

      {/* Edit panel */}
      <SidePanel
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Quote"
        subtitle={editQuote ? `Quote ${editQuote.reference}` : undefined}
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button type="button" onClick={handleEdit} disabled={savingEdit} className="admin-btn-primary">
              {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <FormInput
            label="Customer Account ID"
            name="user_id"
            value={editForm.user_id}
            onChange={(v) => setEditForm((f) => ({ ...f, user_id: v }))}
            placeholder="Customer account UUID"
          />
          <FormInput
            label="Request ID (optional)"
            name="request_id"
            value={editForm.request_id}
            onChange={(v) => setEditForm((f) => ({ ...f, request_id: v }))}
            placeholder="Sourcing request UUID"
          />
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Goods (CNY)"
              name="total_cny"
              type="number"
              step={0.01}
              min={0}
              value={editForm.total_cny}
              onChange={(v) => setEditForm((f) => ({ ...f, total_cny: v }))}
            />
            {usdBox("Goods (USD)", editPreview.totalUsd)}
          </div>
          <p className="-mt-2 text-[11px] text-dark-900/45 tabular-nums">{rateHint}</p>
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Service fee (USD)"
              name="service_fee"
              type="number"
              step={0.01}
              min={0}
              placeholder="Auto"
              value={editForm.service_fee}
              onChange={(v) => setEditForm((f) => ({ ...f, service_fee: v }))}
            />
            <FormInput
              label="Freight Estimate"
              name="freight_estimate"
              type="number"
              step={0.01}
              min={0}
              value={editForm.freight_estimate}
              onChange={(v) => setEditForm((f) => ({ ...f, freight_estimate: v }))}
            />
          </div>
          <FeePreview goods={editPreview.totalUsd} manual={editForm.service_fee}
            reset={() => setEditForm(f => ({ ...f, service_fee: "" }))} />
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Discount"
              name="discount"
              type="number"
              step={0.01}
              min={0}
              value={editForm.discount}
              onChange={(v) => setEditForm((f) => ({ ...f, discount: v }))}
            />
            <FormInput
              label="Deposit %"
              name="deposit_percent"
              type="number"
              step={1}
              min={0}
              value={editForm.deposit_percent}
              onChange={(v) => setEditForm((f) => ({ ...f, deposit_percent: v }))}
            />
          </div>
          <FormInput
            label="Valid Until"
            name="valid_until"
            type="date"
            value={editForm.valid_until}
            onChange={(v) => setEditForm((f) => ({ ...f, valid_until: v }))}
            required
          />
        </div>
      </SidePanel>

      {/* Delete dialog */}
      <ConfirmDialog
        open={!!deleteQuote}
        title="Delete quote"
        message={`Are you sure you want to delete quote ${deleteQuote?.reference || deleteQuote?.request_id || ""}? This cannot be undone.`}
        confirmText="Delete"
        onCancel={() => setDeleteQuote(null)}
        onConfirm={handleDelete}
        loading={deleting}
        danger
      />
    </div>
  );
}
