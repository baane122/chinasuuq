"use client";

import { OperationsRail } from "../OperationsRail";

import { RecordPicker } from "@/components/admin/RecordPicker";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useLiveVersion } from "@/lib/admin/live-store";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Suspense, useState, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage } from "@/lib/admin/supabase-data";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { formatSos, formatUsd } from "@/lib/fx";
import {
  Loader2, CheckCircle2, XCircle, Clock, Plus, Pencil, Trash2,
  TrendingUp, Download, Check, RefreshCw, AlertTriangle
} from "lucide-react";
import type { Payment } from "@/types";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { useToast } from "@/components/admin/Toast";
import FormInput from "@/components/admin/FormInput";
import { PageHeader, StatCard, PageGrid, SectionCard, SearchInput, FilterChips, TableShell, EMPTY_IMAGES, SidePanel, PermissionNotice } from "@/components/admin/ui";
import { RowCapNotice } from "@/components/admin/RowCapNotice";
import { RowWindowBar } from "@/components/admin/RowWindowBar";
import { useRowWindow } from "@/lib/admin/useRowWindow";
import { useAdminPermissions, allowed, permissionCheckFailureNotice, PERMISSIONS } from "@/lib/admin/permissions";

/* ── Constants ─────────────────────────────────────────────────── */

const statusTabs = ["All", "Pending", "Confirmed", "Failed", "Refunded"] as const;

const statusColors: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  confirmed: "bg-green-50 text-green-700 border-green-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  refunded: "bg-purple-50 text-purple-700 border-purple-200",
};

const methodLabels: Record<string, string> = {
  zaad: "ZAAD",
  edahab: "Edahab",
  premier: "Premier",
  evc_plus: "EVC Plus",
  sahal: "Sahal",
  bank_transfer: "Bank Transfer",
  manual: "Manual",
  card: "Card",
};

const methodColors: Record<string, string> = {
  zaad: "bg-blue-50 text-blue-700 border-blue-200",
  edahab: "bg-emerald-50 text-emerald-700 border-emerald-200",
  premier: "bg-violet-50 text-violet-700 border-violet-200",
  evc_plus: "bg-orange-50 text-orange-700 border-orange-200",
  sahal: "bg-cyan-50 text-cyan-700 border-cyan-200",
  bank_transfer: "bg-sky-50 text-sky-700 border-sky-200",
  manual: "bg-gray-50 text-gray-700 border-gray-200",
};

const METHODS = ["zaad", "edahab", "premier", "evc_plus", "sahal", "bank_transfer", "manual", "card"] as const;
const STATUSES = ["pending", "confirmed", "failed", "refunded"] as const;

/* ── Money is per currency ─────────────────────────────────────────
 * payments.amount holds the figure IN THE ROW'S OWN CURRENCY. Evidence from
 * the live consumers: the table defines `amount DECIMAL(12,2)` beside
 * `currency currency_type NOT NULL` (202408010007_orders_payments_refunds.sql),
 * so a USD-only amount would make the column dead; the integrity guard compares
 * amount_refunded against amount on the same row (202609210001), which only
 * holds inside one currency; payment-reconcile flips status and order sync and
 * never re-reads amount as dollars; and recordPayment in supabase-data.ts
 * writes amount+currency exactly as entered. So this screen stores the entered
 * amount with the picked currency (normalized uppercase) and converts only for
 * display: nothing on this page adds two currencies together or prints a
 * shilling figure with a dollar sign. Every amount is summed by currency first
 * and then shown with the matching fx.ts formatter.
 */
type MoneyByCurrency = Record<string, number>;

/** Rows are NOT NULL; this only canonicalizes the currency CODE for display,
 *  falling back to USD when nothing was recorded — never for conversion. */
const currencyOf = (raw: string | null | undefined) =>
  String(raw ?? "").trim().toUpperCase() || "USD";

function formatInCurrency(amount: number, currency: string | null | undefined): string {
  const code = currencyOf(currency);
  if (code === "USD") return formatUsd(amount);
  if (code === "SOS") return formatSos(amount);
  const digits = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(
    Number.isFinite(amount) ? amount : 0
  );
  return `${code} ${digits}`;
}

/** Sum a set of rows without ever mixing currencies. */
function sumByCurrency(rows: Payment[]): MoneyByCurrency {
  const totals: MoneyByCurrency = {};
  for (const p of rows) {
    const code = currencyOf(p.currency);
    totals[code] = (totals[code] ?? 0) + (Number(p.amount) || 0);
  }
  return totals;
}

/** USD leads and the rest follow alphabetically, so the reading order is stable. */
function orderedCurrencies(totals: MoneyByCurrency): string[] {
  return Object.keys(totals).sort((a, b) =>
    a === b ? 0 : a === "USD" ? -1 : b === "USD" ? 1 : a.localeCompare(b)
  );
}

/** "SOS 5,200,000 · $1,234.00" — one entry per currency, never a merged sum. */
function formatByCurrency(totals: MoneyByCurrency): string {
  const codes = orderedCurrencies(totals);
  if (codes.length === 0) return formatUsd(0);
  return codes.map((code) => formatInCurrency(totals[code], code)).join(" · ");
}

const emptyForm = {
  order_id: "",
  amount: "",
  currency: "USD",
  method: "zaad" as string,
  reference: "",
  status: "pending" as string,
};

/* ── Component ─────────────────────────────────────────────────── */

export default function PaymentsPage() {
  return <Suspense fallback={<p>Loading payments…</p>}><PaymentLedger /></Suspense>;
}

function PaymentLedger() {
  const orderId = useSearchParams().get("order");
  return <Payments key={orderId} orderId={orderId} />;
}

function Payments({ orderId }: { orderId: string | null }) {
  const { success, error: toastError } = useToast();
  const perms = useAdminPermissions();
  const canConfirm = allowed(perms, "confirmPayments");
  /** A failed permission read is NOT a denial: can() fails closed for it, and
   *  the operator has to be told which of the two blocked the button — one
   *  answer means "ask for a grant", the other means "check again". */
  const permissionCheckFailed = !perms.loading && perms.checksFailed && !canConfirm;
  const confirmBlockedReason = canConfirm
    ? null
    : permissionCheckFailed
      ? "Confirmation is unavailable until the permission check can be completed."
      : "Your role can’t confirm payments.";
  const [payments, setPayments] = useState<Payment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<string>("All");

  // Modal / form state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [form, setForm] = useState({ ...emptyForm });
  const [formLoading, setFormLoading] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);

  // Delete state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Reconciliation
  const [reconcileMode, setReconcileMode] = useState(false);
  const [reconcileSelected, setReconcileSelected] = useState<Set<string>>(new Set());

  // Set when a fetch returned a full 1000-row page — the read cap hides older rows.
  const [rowCapHit, setRowCapHit] = useState(false);

  /* ── Fetch ──────────────────────────────────────────────────── */

  const fetchPayments = async () => {
    try {
      setIsLoading(true);
      setFetchError(null);
      let query = supabase
        .from("payments")
        .select("id, order_id, amount, currency, method, status, reference, verified_by, verified_at, created_at")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (orderId) query = query.eq("order_id", orderId);
      const { data, error: err } = await query;
      if (err) throw err;
      const rows = (data as Payment[]) || [];
      setPayments(rows);
      setRowCapHit(rows.length >= 1000);
    } catch (err) {
      setFetchError(adminErrorMessage(err, "Failed to load payments"));
    } finally {
      setIsLoading(false);
    }
  };

  /* `payments` IS in the realtime publication (202609270001), so this screen now
   * refetches when a row moves underneath it. Without the dependency it only ever
   * loaded once per mount: a payment recorded on the mobile app, or confirmed by a
   * second admin, stayed invisible here until a manual reload. */
  const liveVersion = useLiveVersion(["payments", "orders"]);
  useLoaderEffect(() => fetchPayments(), [liveVersion, orderId]);

  /* ── Filter ─────────────────────────────────────────────────── */

  const filteredPayments = useMemo(() => {
    return payments.filter((payment) => {
      // `reference` is nullable in the live table — guard with optional chaining.
      const matchesSearch =
        search === "" ||
        payment.reference?.toLowerCase().includes(search.toLowerCase()) ||
        payment.order_id?.toLowerCase().includes(search.toLowerCase()) ||
        payment.method.toLowerCase().includes(search.toLowerCase());
      const matchesTab =
        activeTab === "All" || payment.status === activeTab.toLowerCase();
      return matchesSearch && matchesTab;
    });
  }, [payments, search, activeTab]);

  /* The table renders one window of rows; KPIs, the CSV export and the confirmed
   * total below keep reading `filteredPayments`, so nothing they report changes. */
  const rowWindow = useRowWindow(filteredPayments);

  /* ── KPIs ──────────────────────────────────────────────────── */

  const kpis = useMemo(() => {
    const total = payments.length;
    const pending = payments.filter((p) => p.status === "pending");
    const confirmed = payments.filter((p) => p.status === "confirmed");
    const failed = payments.filter((p) => p.status === "failed");
    const refunded = payments.filter((p) => p.status === "refunded");

    const confirmedByCurrency = sumByCurrency(confirmed);
    const pendingByCurrency = sumByCurrency(pending);
    const failedByCurrency = sumByCurrency(failed);
    const refundedByCurrency = sumByCurrency(refunded);

    // By method — same rule: the money inside a method is broken out per currency.
    const byMethod: Record<string, { count: number; totals: MoneyByCurrency }> = {};
    confirmed.forEach((p) => {
      if (!byMethod[p.method]) byMethod[p.method] = { count: 0, totals: {} };
      byMethod[p.method].count++;
      const code = currencyOf(p.currency);
      byMethod[p.method].totals[code] = (byMethod[p.method].totals[code] ?? 0) + (Number(p.amount) || 0);
    });

    // Today
    const today = new Date().toISOString().slice(0, 10);
    const todayPayments = confirmed.filter((p) => (p.created_at || "").slice(0, 10) === today);
    const todayByCurrency = sumByCurrency(todayPayments);

    return {
      total, pending: pending.length, confirmed: confirmed.length,
      failed: failed.length, refunded: refunded.length,
      confirmedByCurrency, pendingByCurrency, failedByCurrency, refundedByCurrency,
      byMethod, todayByCurrency, todayCount: todayPayments.length,
    };
  }, [payments]);

  /* ── Tab counts ─────────────────────────────────────────────── */

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { All: payments.length };
    payments.forEach((p) => {
      const key = p.status.charAt(0).toUpperCase() + p.status.slice(1);
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [payments]);

  /* ── Form handlers ──────────────────────────────────────────── */

  const openCreate = () => {
    setModalMode("create");
    setEditId(null);
    setForm({ ...emptyForm, order_id: orderId ?? "" });
    setModalOpen(true);
  };

  const openEdit = (payment: Payment) => {
    setModalMode("edit");
    setEditId(payment.id);
    setForm({
      order_id: payment.order_id,
      amount: String(payment.amount),
      currency: payment.currency,
      method: payment.method,
      reference: payment.reference ?? "",
      status: payment.status,
    });
    setModalOpen(true);
  };

  const handleFormSubmit = async () => {
    if (formLoading) return;
    if (!form.order_id || !form.amount || !form.reference.trim()) {
      toastError("Please fill in all required fields");
      return;
    }

    if (!/^\d{1,10}(\.\d{1,2})?$/.test(form.amount) || Number(form.amount) <= 0) {
      toastError("Enter a positive amount with up to two decimal places.");
      return;
    }
    /* `amount` is stored in the row's own currency, so switching the currency on
     * an existing row would silently re-denominate the money the customer paid —
     * a recorded 5,000 SOS becoming 5,000 USD is a 530× error. Editing may fix
     * the reference, method or status; changing the currency of money already
     * recorded means deleting the row and recording the payment again. */
    if (modalMode === "edit") {
      const original = payments.find((p) => p.id === editId);
      if (!original || original.order_id !== form.order_id || !["pending", "failed"].includes(original.status)) {
        toastError("Only pending or failed receipts can be edited on their original order.");
        return;
      }
      if (currencyOf(original.currency) !== currencyOf(form.currency)) {
        toastError(
          `This payment is recorded in ${currencyOf(original.currency)} — ${formatInCurrency(
            Number(original.amount),
            original.currency
          )}. Changing the currency would re-read the same amount as a different currency. Delete the row and record the payment again instead.`
        );
        return;
      }
    }

    setFormLoading(true);
    try {
      const payload = {
        order_id: form.order_id,
        // Amount as typed, in the currency the operator picked — the row means
        // "amount in its own currency" (see the Money-by-currency note above).
        amount: parseFloat(form.amount),
        currency: currencyOf(form.currency),
        method: form.method,
        reference: form.reference.trim(),
      };

      if (modalMode === "create") {
        const { data, error: insertError } = await supabase.from("payments").insert({ ...payload, status: "pending" }).select("id").single();
        if (insertError) throw insertError;
        if (!data?.id) throw new Error("Payment receipt was not confirmed by the server.");
        success("Receipt saved for review");
      } else {
        const { data: updated, error: updateError } = await supabase
          .from("payments").update(payload).eq("id", editId).eq("order_id", form.order_id).in("status", ["pending", "failed"]).select("id");
        if (updateError) throw updateError;
        // RLS denial answers 204 with zero rows, so an unchecked update would
        // report success for a payment that was never written.
        if (!updated || updated.length === 0) {
          throw new Error("The server changed no rows — this payment was not updated. It may have been deleted, or your role cannot edit it.");
        }
        success("Payment updated successfully");
      }
      setModalOpen(false);
      await fetchPayments();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to save payment"));
    } finally {
      setFormLoading(false);
    }
  };

  /* ── Status change ─────────────────────────────────────────── */

  /** Local optimistic patch so a confirmed row stops spinning without refetching
   *  the whole (potentially large) payments table on every action. */
  const applyLocalStatus = (paymentId: string, newStatus: string, extra: Partial<Payment> = {}) => {
    setPayments((prev) =>
      prev.map((p) => (p.id === paymentId ? { ...p, status: newStatus as Payment["status"], ...extra } : p))
    );
  };

  // Confirmation always goes through payment-reconcile, including on a 404.
  const directStatusUpdate = async (paymentId: string, newStatus: string) => {
    if (!canConfirm || newStatus === "confirmed") throw new Error("Payment verification is required.");
    const updateData = { status: newStatus, verified_by: null, verified_at: null };
    const { data: updated, error: updateError } = await supabase
      .from("payments")
      .update(updateData)
      .eq("id", paymentId)
      .select("id");
    if (updateError) throw updateError;
    // A blocked write answers 204/0 rows with no error; flipping local state on
    // that would show a confirmed payment the database never accepted.
    if (!updated || updated.length === 0) {
      throw new Error("The server changed no rows — this payment's status was not saved.");
    }
    applyLocalStatus(paymentId, newStatus, { verified_by: undefined, verified_at: undefined });
  };

  // A confirmation is complete only when reconciliation returns the linked order.
  const confirmOne = async (
    paymentId: string
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!canConfirm) return { ok: false, message: confirmBlockedReason ?? "Your role can’t confirm payments." };
    try {
      const { data, error } = await supabase.functions.invoke("payment-reconcile", {
        body: { payment_id: paymentId },
      });

      // supabase.functions.invoke attaches the HTTP status to error.context.
      const status = (error as unknown as { context?: { status?: number } })?.context?.status;

      if (error) {
        if (status === 404) return { ok: false, message: "Payment reconciliation is unavailable. No confirmation was submitted." };
        return {
          ok: false,
          message:
            status === 401 || status === 403
              ? "Confirmation rejected: your session lacks permission for payment-reconcile."
              : `Reconciliation failed: ${(error as Error).message || "unknown error"}`,
        };
      }

      const res = data as { ok?: boolean; order_id?: string | null; error?: string } | null;
      if (res?.ok && res.order_id && res.order_id === payments.find(p => p.id === paymentId)?.order_id) {
        applyLocalStatus(paymentId, "confirmed", { verified_at: new Date().toISOString() });
        return { ok: true };
      }
      return { ok: false, message: res?.error || "Reconciliation rejected the payment" };
    } catch (err) {
      return {
        ok: false,
        message: adminErrorMessage(err, "Failed to confirm payment"),
      };
    }
  };

  const handleStatusChange = async (paymentId: string, newStatus: string) => {
    if (!canConfirm || reconciling) return;
    setReconciling(true);
    try {
      if (newStatus !== "confirmed") {
        await directStatusUpdate(paymentId, newStatus);
        success(`Payment status updated to ${newStatus}`);
        return;
      }
      const result = await confirmOne(paymentId);
      if (result.ok) success("Payment confirmed and synced to its order");
      else toastError(result.message || "Failed to update status");
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to update status"));
    } finally {
      setReconciling(false);
    }
  };

  /* ── Bulk reconcile ────────────────────────────────────────── */

  const [reconciling, setReconciling] = useState(false);
  const selectedPending = filteredPayments.filter(p => p.status === "pending" && reconcileSelected.has(p.id));
  const handleBulkConfirm = async () => {
    if (!canConfirm || reconciling) return;
    const ids = selectedPending.map(row => row.id);
    if (!ids.length) return;
    setReconciling(true);
    let okCount = 0;
    let lastErr: string | undefined;
    for (const id of ids) {
      const result = await confirmOne(id);
      if (result.ok) okCount++;
      else lastErr = result.message;
    }
    if (okCount === ids.length) success(`${okCount} payments confirmed and synced to their orders`);
    else toastError(`${okCount} of ${ids.length} confirmed. ${lastErr || "Check the receipts."}`);
    setReconciling(false);
    setReconcileSelected(new Set());
    setReconcileMode(false);
  };

  /* ── Delete ─────────────────────────────────────────────────── */

  const openDelete = (payment: Payment) => {
    setDeleteTarget(payment);
    setDeleteOpen(true);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      const { data, error: deleteError } = await supabase
        .from("payments").delete().eq("id", deleteTarget.id).in("status", ["pending", "failed"]).select("id");
      if (deleteError) throw deleteError;
      // RLS denial on delete returns 204 with 0 rows and NO error — verify rows came back.
      if (!data || data.length === 0) {
        toastError("Blocked by permissions — nothing was deleted");
        return;
      }
      success("Payment deleted successfully");
      setDeleteOpen(false);
      setDeleteTarget(null);
      await fetchPayments();
    } catch (err) {
      toastError(adminErrorMessage(err, "Failed to delete payment"));
    } finally {
      setDeleteLoading(false);
    }
  };

  /* ── Export ─────────────────────────────────────────────────── */

  const handleExport = () => {
    const headers = ["Reference", "Order ID", "Amount", "Currency", "Method", "Status", "Verified At", "Date"];
    const rows = filteredPayments.map((p) => [
      p.reference ?? "", p.order_id, String(p.amount), p.currency,
      methodLabels[p.method] || p.method, p.status,
      p.verified_at ? formatDateTime(p.verified_at) : "",
      p.created_at ? formatDate(p.created_at) : "",
    ]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payments-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    success(`Exported ${filteredPayments.length} payments`);
  };

  /* ── Render ─────────────────────────────────────────────────── */

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      {orderId && <div className="admin-card flex flex-wrap items-center gap-3 p-4 text-sm">
        <Link className="font-semibold" href={"/admin/orders?open=" + encodeURIComponent(orderId)}>Order {orderId.slice(0,8)} ↗</Link>
        <span>Check the receipt before confirming payment.</span>
        <Link href="/admin/payments" className="admin-btn-outline ml-auto">All payments</Link>
      </div>}
      <PageHeader
        eyebrow="Unified Market · Operations"
        title="Payments"
        subtitle="Customer payments — Zaad, Edahab, EVC Plus, bank transfer & crypto"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={handleExport} disabled={isLoading || !!fetchError || !filteredPayments.length} className="admin-btn-outline">
              <Download className="h-4 w-4" />
              Export
            </button>
            <button onClick={openCreate} className="admin-btn-primary">
              <Plus className="h-4 w-4" />
              Record Payment
            </button>
          </div>
        }
      />
      <OperationsRail desk="payments" />


      {rowCapHit && <RowCapNotice noun="payments" />}

      {/* ── KPI Stats ──
          Each card lists one amount per currency instead of a single figure: SOS
          and USD are never added together, so a shilling payment cannot masquerade
          as dollars. */}
      <PageGrid>
        <StatCard label="Pending Verification" value={isLoading || fetchError ? "—" : formatByCurrency(kpis.pendingByCurrency)} deltaLabel={isLoading || fetchError ? undefined : `${kpis.pending} payments awaiting review`} icon={Clock} tone="warning" delay={0} />
        <StatCard label="Confirmed Revenue" value={isLoading || fetchError ? "—" : formatByCurrency(kpis.confirmedByCurrency)} deltaLabel={isLoading || fetchError ? undefined : `${kpis.confirmed} payments verified`} icon={CheckCircle2} tone="success" delay={1} />
        <StatCard label="Failed" value={isLoading || fetchError ? "—" : kpis.failed} deltaLabel={isLoading || fetchError ? undefined : formatByCurrency(kpis.failedByCurrency)} icon={XCircle} tone="error" delay={2} />
        <StatCard label="Today's Revenue" value={isLoading || fetchError ? "—" : formatByCurrency(kpis.todayByCurrency)} deltaLabel={isLoading || fetchError ? undefined : `${kpis.todayCount} payments today`} icon={TrendingUp} tone="brand" delay={3} />
      </PageGrid>

      {/* ── Revenue by Method ── */}
      <SectionCard title="Confirmed Revenue by Method" subtitle="Where your verified revenue comes from, listed per currency">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {METHODS.map((m) => {
            const data = kpis.byMethod[m] || { count: 0, totals: {} };
            return (
              <div key={m} className="rounded-lg bg-warm-100 px-3 py-2 text-center">
                <p className="text-[10px] font-semibold text-dark-900/40 uppercase">{methodLabels[m]}</p>
                <p className="text-sm font-bold text-dark-900 mt-1">{isLoading || fetchError ? "—" : formatByCurrency(data.totals)}</p>
                <p className="text-[10px] text-dark-900/30">{isLoading || fetchError ? "Unavailable" : `${data.count} txns`}</p>
              </div>
            );
          })}
        </div>
      </SectionCard>

      {/* ── Permission state (payments confirm is the money-moving action) ── */}
      {!perms.loading && !perms.configured && !perms.checksFailed && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <RefreshCw className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Permissions not configured</p>
            <p className="mt-0.5 text-[13px] leading-relaxed">
              The role/permission tables are empty, so every staff member can currently confirm
              payments. Server RLS still restricts this console to staff &amp; super admins.
            </p>
          </div>
        </div>
      )}
      {!perms.loading && perms.configured && !canConfirm && (
        <PermissionNotice required={`${PERMISSIONS.confirmPayments.resource}:${PERMISSIONS.confirmPayments.action}`} />
      )}
      {permissionCheckFailed && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Couldn’t check your permissions</p>
            <p className="mt-0.5 text-[13px] leading-relaxed">
              {permissionCheckFailureNotice(perms)}
            </p>
            <button onClick={perms.reload} className="admin-btn-outline mt-3 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Check again
            </button>
          </div>
        </div>
      )}

      {/* ── Search + Controls ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by reference, order ID, or method..."
          className="max-w-md flex-1"
        />
        <div className="flex items-center gap-2">
          {reconcileMode ? (
            <>
              <span className="text-xs font-semibold text-brand-600">{selectedPending.length} selected</span>
              <button
                onClick={handleBulkConfirm}
                disabled={selectedPending.length === 0 || !canConfirm || reconciling}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                title={confirmBlockedReason ?? undefined}
              >
                <Check className="h-3 w-3" />
                Confirm Selected
              </button>
              <button
                onClick={() => { setReconcileMode(false); setReconcileSelected(new Set()); }}
                className="admin-btn-ghost"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              onClick={() => setReconcileMode(true)}
              disabled={!canConfirm}
              className="admin-btn-outline disabled:cursor-not-allowed disabled:opacity-50"
              title={confirmBlockedReason ?? undefined}
            >
              <RefreshCw className="h-3 w-3" />
              Reconcile
            </button>
          )}
        </div>
      </div>

      {/* ── Status chips ── */}
      <FilterChips<string>
        options={statusTabs.map((tab) => ({ value: tab, label: tab, count: tabCounts[tab] }))}
        value={activeTab}
        onChange={setActiveTab}
      />

      {/* ── Payments table ── */}
      <TableShell
        isLoading={isLoading}
        error={fetchError}
        errorRetry={fetchPayments}
        hasData={filteredPayments.length > 0}
        filtered={!!search || activeTab !== "All"}
        emptyImage={EMPTY_IMAGES.payments}
        emptyTitle="No payments recorded"
        emptySubtitle="Payments appear here as customers pay for their orders."
      >
      <div className="rounded-2xl bg-white border border-dark-900/[0.06] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table data-mobile-rows className="admin-table w-full">
            <thead>
              <tr>
                {reconcileMode && <th className="w-10" />}
                <th>Reference</th>
                <th>Order</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Status</th>
                <th className="hidden lg:table-cell">Verified</th>
                <th>Date</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-900/[0.04]">
              {rowWindow.visible.map((payment) => (
                  <tr
                    key={payment.id}
                    className={cn(
                      "hover:bg-dark-50/50 transition-colors",
                      reconcileSelected.has(payment.id) && "bg-brand-50/50"
                    )}
                  >
                    {reconcileMode && (
                      <td data-label="Select" className="px-4 py-3">
                        <button
                          aria-label={"Select payment " + (payment.reference || payment.id)} aria-pressed={reconcileSelected.has(payment.id)}
                          disabled={payment.status !== "pending" || reconciling || !canConfirm}
                          onClick={() => {
                            setReconcileSelected((prev) => {
                              const n = new Set(prev);
                              if (n.has(payment.id)) n.delete(payment.id); else n.add(payment.id);
                              return n;
                            });
                          }}
                        >
                          {reconcileSelected.has(payment.id) ? (
                            <CheckCircle2 className="h-4 w-4 text-brand-500" />
                          ) : (
                            <div className="h-4 w-4 rounded border border-dark-300" />
                          )}
                        </button>
                      </td>
                    )}
                    <td data-label="Reference" className="px-6 py-3.5">
                      <span className="text-sm font-medium text-dark-900 font-mono">{payment.reference || "—"}</span>
                    </td>
                    <td data-label="Order" className="px-6 py-3.5">
                      <span className="text-sm text-brand-500 font-mono text-xs">{payment.order_id.slice(0, 8)}...</span>
                    </td>
                    <td data-label="Amount" className="px-6 py-3.5">
                      <span className="text-sm font-semibold text-dark-900">{formatInCurrency(payment.amount, payment.currency)}</span>
                    </td>
                    <td data-label="Method" className="px-6 py-3.5">
                      <span className={cn(
                        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                        methodColors[payment.method] || "bg-dark-50 text-dark-500 border-dark-200"
                      )}>
                        {methodLabels[payment.method] || payment.method}
                      </span>
                    </td>
                    <td data-label="Status" className="px-6 py-3.5">
                      <select
                        aria-label={"Payment status " + (payment.reference || payment.id)}
                        disabled={!canConfirm || reconciling}
                        value={payment.status}
                        onChange={(e) => handleStatusChange(payment.id, e.target.value)}
                        className={cn(
                          "rounded-lg border-0 px-2.5 py-1 text-xs font-medium capitalize focus:outline-none focus:ring-2 focus:ring-brand-500/30 cursor-pointer",
                          statusColors[payment.status] || "bg-dark-50 text-dark-500"
                        )}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Verified" className="px-6 py-3.5 hidden lg:table-cell">
                      {payment.verified_at ? (
                        <span className="text-xs text-emerald-600">{formatDate(payment.verified_at)}</span>
                      ) : (
                        <span className="text-xs text-dark-300">—</span>
                      )}
                    </td>
                    <td data-label="Date" className="px-6 py-3.5">
                      <span className="text-sm text-dark-400">
                        {formatDate(payment.created_at ?? new Date().toISOString())}
                      </span>
                    </td>
                    <td data-label="Actions" className="px-6 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          disabled={!(["pending", "failed"].includes(payment.status)) || reconciling}
                          onClick={() => openEdit(payment)}
                          className="rounded-lg p-1.5 text-dark-400 hover:bg-dark-50 hover:text-brand-500 transition-all"
                          title="Edit payment"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          disabled={!(["pending", "failed"].includes(payment.status)) || reconciling}
                          onClick={() => openDelete(payment)}
                          className="rounded-lg p-1.5 text-dark-400 hover:bg-red-50 hover:text-red-500 transition-all"
                          title="Delete payment"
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
        <RowWindowBar win={rowWindow} noun="payments" />
        {filteredPayments.length > 0 && (
          <div className="border-t border-dark-900/[0.04] px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-dark-400">
            {/* The count of what the FILTER matched, which is what the total beside
                it is computed from. The pager above owns "which slice is on screen". */}
            <span>{filteredPayments.length} of {payments.length} payments match</span>
            <span className="font-semibold text-emerald-600">
              Confirmed total: {formatByCurrency(sumByCurrency(filteredPayments.filter((p) => p.status === "confirmed")))}
            </span>
          </div>
        )}
      </div>
      </TableShell>

      {/* ── Create / Edit Panel ── */}
      <SidePanel
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={modalMode === "create" ? "Record Payment" : "Edit Payment"}
        subtitle="Amount, method and verification details"
        width="max-w-xl"
        footer={
          <>
            <button onClick={() => setModalOpen(false)} className="admin-btn-ghost">Cancel</button>
            <button onClick={handleFormSubmit} disabled={formLoading} className="admin-btn-primary">
              {formLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {modalMode === "create" ? "Record Payment" : "Save Changes"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {modalMode === "edit" || orderId ?
            <p className="break-all text-sm">Order · {form.order_id}</p> :
            <RecordPicker kind="order" required value={form.order_id} onChange={v => setForm(f => ({ ...f, order_id: v }))} />}
          <div className="grid grid-cols-2 gap-4">
            <FormInput
              label="Amount"
              name="amount"
              type="number"
              value={form.amount}
              onChange={(v) => setForm((f) => ({ ...f, amount: v }))}
              placeholder="0.00"
              required
              min={0}
              step={0.01}
            />
            <FormInput
              label="Currency"
              name="currency"
              value={form.currency}
              onChange={(v) => setForm((f) => ({ ...f, currency: v }))}
              placeholder="USD"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-dark-700">Method <span className="text-red-500">*</span></label>
            <select
              value={form.method}
              onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))}
              className="w-full rounded-xl border border-dark-200 bg-white px-3.5 py-2.5 text-sm text-dark-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 transition-all"
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>{methodLabels[m]}</option>
              ))}
            </select>
          </div>
          <FormInput
            label="Reference"
            name="reference"
            value={form.reference}
            onChange={(v) => setForm((f) => ({ ...f, reference: v }))}
            placeholder="e.g. TXN-12345"
            required
          />
          <p className="text-sm text-[var(--admin-text-muted)]">Review and confirm receipts separately in the payments list.</p>
        </div>
      </SidePanel>

      {/* ── Delete Confirm Dialog ── */}
      <ConfirmDialog
        open={deleteOpen}
        title="Delete Payment"
        message={
          deleteTarget
            ? `Are you sure you want to delete payment ${deleteTarget.reference || "—"} for ${formatInCurrency(deleteTarget.amount, deleteTarget.currency)}? This action cannot be undone.`
            : ""
        }
        onCancel={() => { setDeleteOpen(false); setDeleteTarget(null); }}
        onConfirm={handleDelete}
        confirmText="Delete"
        loading={deleteLoading}
        danger
      />
    </div>
  );
}
