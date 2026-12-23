"use client";

import { OperationsRail } from "../OperationsRail";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useLiveVersion } from "@/lib/admin/live-store";
/**
 * Operational Queue — Mission Control.
 *
 * A single triage list of the things that need a human decision right now:
 * orders waiting on payment confirmation and sourcing requests blocked on a
 * supplier choice. Data is queried directly from orders + sourcing_requests
 * tables (the old edge function was removed; this page produces the same view).
 *
 * Payment review opens the linked transactions. The order is updated by
 * the payment reconciliation service only after a receipt is verified.
 *
 * HONEST LIMITS
 *  - Dismiss is persisted per staff member (public.queue_dismissals), so an item
 *    set aside stays set aside across reloads and other tabs. It hides the item
 *    from that staff member only; the order/sourcing request is untouched.
 */

import { useCallback, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  ClipboardList,
  CreditCard,
  RefreshCw,
  X,
  ArrowRight,
  Loader2,
} from "lucide-react";
import {
  PageHeader,
  StatCard,
  PageGrid,
  SectionCard,
  EmptyState,
  ErrorState,
  SkeletonBlock,
  EMPTY_IMAGES,
} from "@/components/admin/ui";
import { useToast } from "@/components/admin/Toast";
import { adminErrorMessage } from "@/lib/admin/supabase-data";

interface QueueItem {
  id: string;
  kind: "order_confirmation" | "purchase_blocked";
  priority: "high" | "normal" | "low";
  status: string;
  problem: string;
  why: string;
  evidence: string[];
  recommendedAction: string;
  orderId?: string;
  createdAt?: string;
}

export default function OperationalQueuePage() {
  const { success, error: toastError } = useToast();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data: sess } = await supabase.auth.getSession();
    if (!sess?.session) {
      setError("Your admin session has expired. Sign in again and reopen this page.");
      setLoading(false);
      return;
    }
    try {
      // Live columns only (verified against project athkmrvsaijwgsyvwrbp):
      //  * orders has NO customer_name — it is derived from profiles below.
      //  * sourcing_requests has NO reference/notes — it carries
      //    product_description and internal_notes.
      //  * sourcing_status has NO awaiting_supplier/pending_approval; the live
      //    enum is (pending, assigned, quoted, approved, purchased, cancelled).
      //    Both queries used to answer 42703/22P02, so this page rendered a
      //    permanent "Could not load the operational queue" for every staff user.
      const [pendingOrders, pendingSourcing] = await Promise.all([
        supabase
          .from("orders")
          .select("id, reference, user_id, status, payment_status, total_usd, created_at")
          .in("status", ["pending", "confirmed"])
          .eq("payment_status", "pending")
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("sourcing_requests")
          .select("id, user_id, status, product_description, internal_notes, created_at")
          .in("status", ["pending", "assigned", "quoted"])
          .order("created_at", { ascending: false })
          .limit(50),
      ]);

      const ordersErr = pendingOrders.error;
      const srcErr = pendingSourcing.error;
      const err = ordersErr || srcErr;
      if (err) {
        setError(err.message || "Could not load the operational queue.");
        setItems([]);
      } else {
        // Customer names are a second, batched read over profiles (the orders
        // table has no name column). Non-fatal: an unreadable profile leaves the
        // row labelled "Guest" instead of hiding the queue.
        const userIds = [
          ...new Set(
            [...(pendingOrders.data || []), ...(pendingSourcing.data || [])]
              .map((r) => (r as { user_id?: string | null }).user_id)
              .filter((v): v is string => !!v)
          ),
        ] as string[];
        const nameById = new Map<string, string>();
        if (userIds.length) {
          const { data: profs } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", userIds.slice(0, 200));
          const names = Array.isArray(profs)
            ? (profs as { id?: string | null; full_name?: string | null }[])
            : [];
          for (const p of names) {
            if (p?.id) nameById.set(p.id, p.full_name || "");
          }
        }
        const customerName = (row: { user_id?: string | null }) =>
          (row.user_id ? nameById.get(row.user_id) : "") || "";

        const queueItems: QueueItem[] = [
          ...(pendingOrders.data || []).map((o) => {
            const name = customerName(o);
            return {
              id: o.id,
              kind: "order_confirmation" as const,
              priority: "high" as const,
              status: o.payment_status,
              problem: `Order ${o.reference} — payment pending`,
              why: `${name ? `Customer ${name}` : "Guest"} — $${Number(o.total_usd || 0).toFixed(2)} unpaid`,
              evidence: [`orders:${o.id}`],
              recommendedAction: "Check the receipt in Payments before confirming.",
              orderId: o.id,
              createdAt: o.created_at,
            };
          }),
          ...(pendingSourcing.data || []).map((s) => {
            const name = customerName(s);
            return {
              id: s.id,
              kind: "purchase_blocked" as const,
              priority: (s.status === "pending" ? "normal" : "high") as QueueItem["priority"],
              status: s.status,
              problem: `Sourcing request — ${s.status}`,
              why:
                s.internal_notes ||
                s.product_description ||
                (name ? `Requested by ${name}` : "Awaiting supplier decision"),
              evidence: [`sourcing_requests:${s.id}`],
              recommendedAction: "Review and approve or reject the sourcing request",
              createdAt: s.created_at,
            };
          }),
        ];
        setItems(queueItems);
        setGeneratedAt(new Date().toISOString());

        // Dismissals are per staff member and persisted, so they survive the
        // reload this page does. RLS already narrows the read to this user's own
        // rows. A failed read leaves the queue SHOWING everything: an unreadable
        // dismissal table must never silently hide work.
        const { data: dism, error: dismErr } = await supabase
          .from("queue_dismissals")
          .select("item_id");
        setDismissed(new Set(dismErr ? [] : (dism || []).map((d) => (d as { item_id: string }).item_id)));
        if (dismErr) {
          toastError("Dismissed items could not be read back, so every open item is shown.");
        }
      }
    } catch (e) {
      setError(adminErrorMessage(e, "Failed to load queue."));
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  /* Both source tables (orders, sourcing_requests) are in the realtime
   * publication. The queue is the screen an operator leaves open while working,
   * so a row that arrives from the mobile app or another admin must appear
   * without a reload — previously this list only ever loaded once per mount. */
  const liveVersion = useLiveVersion(["orders", "sourcing_requests"]);
  useLoaderEffect(() => load(), [load, liveVersion]);

  const dismiss = useCallback(
    async (item: QueueItem) => {
      // Optimistic: hide immediately so the row does not linger under the
      // cursor, then persist. A failed write puts it straight back — hiding
      // work that the server never recorded would be a false "handled".
      setDismissed((prev) => new Set(prev).add(item.id));
      const { error: writeErr } = await supabase
        .from("queue_dismissals")
        .insert({ item_id: item.id, item_kind: item.kind });
      if (writeErr) {
        setDismissed((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        toastError(
          writeErr.code === "23505"
            ? "That item was already dismissed."
            : `Could not save the dismissal — the item stays in the queue. ${writeErr.message}`
        );
      }
    },
    [toastError]
  );

  const undismiss = useCallback(
    async (id: string) => {
      const { data: removed, error: delErr } = await supabase
        .from("queue_dismissals")
        .delete()
        .eq("item_id", id)
        .select("item_id");
      if (delErr) {
        toastError(`Could not restore the item. ${delErr.message}`);
        return false;
      }
      // Zero rows back means nothing was un-dismissed; the item stays hidden.
      if (!removed || removed.length === 0) {
        toastError("The item could not be restored — the server removed no rows.");
        return false;
      }
      setDismissed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      return true;
    },
    [toastError]
  );

  const visible = items.filter((i) => !dismissed.has(i.id));
  const highCount = visible.filter((i) => i.priority === "high").length;
  const orderCount = visible.filter((i) => i.kind === "order_confirmation").length;
  const sourcingCount = visible.filter((i) => i.kind === "purchase_blocked").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Unified Market · Operations"
        title="Operational Queue"
        subtitle="Every item that needs a staff decision right now — derived live from orders and sourcing"
        actions={
          <button onClick={load} disabled={loading} className="admin-btn-outline">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Refresh
          </button>
        }
      />
      <OperationsRail desk="queue" />


      <PageGrid>
        <StatCard label="Open items" value={loading || error ? "—" : visible.length} icon={AlertTriangle} tone="brand" delay={0} />
        <StatCard label="High priority" value={loading || error ? "—" : highCount} icon={AlertTriangle} tone="error" delay={1} />
        <StatCard label="Awaiting confirmation" value={loading || error ? "—" : orderCount} icon={CreditCard} tone="warning" delay={2} />
        <StatCard label="Sourcing decisions" value={loading || error ? "—" : sourcingCount} icon={ClipboardList} tone="info" delay={3} />
      </PageGrid>

      {generatedAt && !loading && !error && (
        <p className="text-xs text-dark-900/40 dark:text-neutral-500">
          Snapshot generated {new Date(generatedAt).toLocaleString()} · reloads fresh on every refresh.
        </p>
      )}

      <SectionCard
        title="Items needing attention"
        subtitle={
          dismissed.size > 0
            ? `${dismissed.size} item${dismissed.size === 1 ? "" : "s"} dismissed by you — saved, so they stay hidden after reload.`
            : "Review payments and sourcing requests. Dismissing an item only hides it for you."
        }
        actions={
          dismissed.size > 0 ? (
            <button
              onClick={async () => {
                // Restore everything this user hid. Sequential on purpose: the
                // list is small and one toast per failure is clearer than a
                // batch error the operator cannot map back to a row.
                let count = 0;
                for (const id of dismissed) if (await undismiss(id)) count++;
                if (count === dismissed.size) success("Dismissed items restored.");
              }}
              className="admin-btn-ghost h-8 px-3 text-xs"
            >
              Restore {dismissed.size} dismissed
            </button>
          ) : null
        }
      >
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-[92px] w-full" />
            ))}
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : visible.length === 0 ? (
          <EmptyState
            image={EMPTY_IMAGES.generic}
            compact={false}
            title="Nothing needs your attention"
            subtitle="No orders awaiting confirmation, no sourcing requests blocked."
          />
        ) : (
          <div className="space-y-3">
            {visible.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-dark-900/[0.06] bg-warm-50 p-4 transition-colors hover:border-dark-900/10 dark:border-white/[0.08] dark:bg-dark-950"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600">
                      {item.kind === "order_confirmation" ? (
                        <CreditCard className="h-4.5 w-4.5" />
                      ) : (
                        <ClipboardList className="h-4.5 w-4.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-dark-900 dark:text-neutral-100">{item.problem}</p>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                            item.priority === "high"
                              ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
                              : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30"
                          )}
                        >
                          {item.priority}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-dark-900/55 dark:text-neutral-400">{item.why}</p>
                      <p className="mt-1.5 text-xs text-dark-900/45 dark:text-neutral-500">
                        <span className="font-semibold">Suggested:</span> {item.recommendedAction}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.kind === "order_confirmation" && item.orderId && (
                      <Link className="admin-btn-primary" href={`/admin/payments?order=${encodeURIComponent(item.orderId)}`}>
                        Review payment
                      </Link>
                    )}
                    <Link
                      href={
                        item.kind === "order_confirmation"
                          ? `/admin/orders?open=${encodeURIComponent(item.orderId || "")}`
                          : `/admin/sourcing/?q=${encodeURIComponent(item.id)}`
                      }
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-dark-900/10 bg-white px-3 text-xs font-medium text-dark-900/70 transition hover:bg-dark-50 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-300 dark:hover:bg-white/5"
                    >
                      Open <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      onClick={() => dismiss(item)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-dark-900/40 transition hover:bg-dark-900/5 hover:text-dark-900 dark:text-neutral-500 dark:hover:bg-white/5"
                      title="Dismiss for me (saved — it stays hidden after reload)"
                      aria-label="Dismiss"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
