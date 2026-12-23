"use client";

/**
 * Notification Composer — Mission Control.
 *
 * Lets staff push an in-app message into the customer inbox that the mobile app
 * actually reads. The recipient/column shape here is the LIVE one the mobile
 * inbox queries (`notifications.user_id / body / read`), NOT the older names in
 * the repo migrations (`profile_id / message / is_read`) — writing the wrong
 * columns is exactly why the mobile inbox was empty. We try the live shape and
 * fall back to the legacy shape on a missing-column error, so the send lands
 * whichever way this project's database is currently shaped.
 *
 * SEND HISTORY AND RECALL ARE REAL (verified 2026-11-13 against pg_policies).
 * The screen used to keep a session-local array and admit it could not recall
 * anything. Production now has:
 *   notifications_select_staff  SELECT  is_staff_or_admin()
 *   notifications_delete_staff  DELETE  is_staff_or_admin()
 * so this screen lists what was actually sent and can delete it for real.
 *
 * WHAT MAKES A SEND ADDRESSABLE
 * A broadcast is many rows (one per recipient), so grouping them by `created_at`
 * would be wrong — each row gets its own timestamp. Every row instead carries a
 * `data.broadcast_id` (plus the audience label and the attempted/failed counts),
 * written into the existing `data jsonb` column the mobile inbox ignores. That is
 * what the panel groups on, so "delete this send" removes exactly the rows that
 * send created — not a time window that might catch someone else's message.
 *
 * WHAT THE MIGRATION ADDS
 * `created_by` does not exist on every deployment. When present it records the
 * author (DEFAULT auth.uid(), so it cannot be spoofed from the browser) and the
 * panel can say who sent a message; when absent the panel still lists and deletes
 * staff-visible rows, it just cannot attribute them. See
 * supabase/migrations/202611130001_notification_send_provenance.sql.
 */

import { useCallback, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { cn } from "@/lib/utils";
import { adminErrorMessage, isMissingColumnError, sanitizeOrFilter } from "@/lib/admin/supabase-data";
import type { LucideIcon } from "lucide-react";

/**
 * The notification row this screen WRITES, in the live column vocabulary the
 * mobile inbox reads (user_id / body / read).
 *
 * The legacy generation (profile_id / message / is_read / channel) is still
 * tried when the live insert reports a missing column — see the file header.
 * Those rows are produced by buildLegacyRow() and reach the client through one
 * documented cast at the fallback, because the untyped Supabase client infers
 * its insert overload from the first call site and cannot describe both.
 */
type NotificationInsertRow = {
  user_id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  created_at: string;
  data?: { broadcast_id: string; audience: string; attempted: number };
};
import {
  PageHeader,
  SectionCard,
  Field,
  EmptyState,
  EMPTY_IMAGES,
} from "@/components/admin/ui";
import { PartialJoinNotice } from "@/components/admin/PartialJoinNotice";
import { useToast } from "@/components/admin/Toast";
import {
  Send,
  Users,
  User,
  Search,
  Trash2,
  Loader2,
  Megaphone,
  Info,
  Check,
  KeyRound,
  AlertTriangle,
  RefreshCw,
  Smartphone, Bell, Copy, FilterX,
} from "lucide-react";

type Audience = "all" | "customer" | "id";

// Exactly the labels of the live notification_type enum, verified against
// production: order_update | payment | shipment | support | promotion | system.
// The previous list invented four that the database rejects with 22P02
// ("invalid input value for enum notification_type"), so those picks failed the
// whole broadcast — including the default, which made every send fail.
const TYPES: { value: string; label: string }[] = [
  { value: "system", label: "System announcement" },
  { value: "promotion", label: "Promotion" },
  { value: "order_update", label: "Order update" },
  { value: "shipment", label: "Shipment update" },
  { value: "payment", label: "Payment update" },
  { value: "support", label: "Support message" },
];

/**
 * How many recipient ids one broadcast read is allowed to pull. It is a real
 * ceiling, not a page size: above it the send would build an even larger
 * per-batch statement set, so the read stops and the screen must SAY it stopped.
 * `count: "exact"` still reports the true audience beside the capped rows, so a
 * truncated "All customers" send is never presented as a complete one.
 */
const RECIPIENT_READ_CAP = 5000;

/**
 * How many notification rows one history read pulls. Each row is one delivered
 * copy, so this is a real ceiling on what the panel can show — a send that
 * reached more recipients than this would be counted short. It is stated in the
 * UI when hit rather than silently truncating a count.
 */
const HISTORY_READ_CAP = 2000;

interface CustomerHit {
  id: string;
  full_name: string | null;
  email: string | null;
}

/** One broadcast, reconstructed from the rows it actually wrote. */
interface SentLog {
  /** `data.broadcast_id` written into every row — the recall key. */
  id: string;
  at: string;
  title: string;
  body: string;
  type: string;
  audience: string;
  /** Rows that exist in the table right now, not the number claimed at send time. */
  delivered: number;
  /** Author recorded by `created_by`; null when the column is absent or the writer had no JWT. */
  sentBy: string | null;
  /** True for broadcasts written before broadcast_id existed (grouped by timestamp). */
  legacy: boolean;
}

export default function NotificationsComposerPage() {
  const { success, error: toastError, info } = useToast();

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [type, setType] = useState<string>("system");

  const [audience, setAudience] = useState<Audience>("all");
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerHit[]>([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerHit | null>(null);
  const [profileId, setProfileId] = useState("");

  const [sending, setSending] = useState(false);
  const [log, setLog] = useState<SentLog[]>([]);
  /** True while the history is being re-read; the panel must not show "No sends
   *  yet" until a read has actually answered. */
  const [logLoading, setLogLoading] = useState(true);
  /** Non-null when the history read FAILED — "empty" and "unreadable" are
   *  different statements about the same blank panel. */
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyType, setHistoryType] = useState("");
  const [logError, setLogError] = useState<string | null>(null);
  const [logRefreshKey, setLogRefreshKey] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Set when "All customers" could not enumerate the whole audience (read cap),
  // so the send is reported as partial instead of looking complete.
  const [capNotice, setCapNotice] = useState<string | null>(null);

  const canSend =
    title.trim().length > 0 &&
    body.trim().length > 0 &&
    (audience === "all" ||
      (audience === "customer" && !!selectedCustomer) ||
      (audience === "id" && profileId.trim().length > 0));

  /**
   * Rebuild the send history from the rows themselves.
   *
   * A broadcast is N rows sharing `data.broadcast_id`; rows written before that
   * key existed (or by a writer that omits `data`) fall back to grouping on
   * `created_at`, and are flagged `legacy` so the panel can admit the grouping is
   * a time window rather than a real batch identity.
   *
   * The count shown is rows that exist NOW — not the tally the send reported. If
   * someone deleted half a broadcast, the panel must show what is left.
   */
  const loadHistory = useCallback(async () => {
    setLogLoading(true);
    setLogError(null);
    try {
      // `created_by` only exists once the provenance migration has run. A
      // database without it must still list and recall sends, so the author
      // column is optional: a missing-column error retries without it rather
      // than turning a working history into a failed read.
      const base = "id, title, body, type, created_at, data";
      // The two selects infer different row shapes, so the result is widened to
      // the fields both can supply; `created_by` is read as optional.
      let res: { data: unknown[] | null; error: { code?: string; message?: string } | null } =
        await supabase
          .from("notifications")
          .select(`${base}, created_by`)
          .order("created_at", { ascending: false })
          .limit(HISTORY_READ_CAP);
      if (res.error && isMissingColumnError(res.error)) {
        res = await supabase
          .from("notifications")
          .select(base)
          .order("created_at", { ascending: false })
          .limit(HISTORY_READ_CAP);
      }
      if (res.error) throw res.error;
      const data = res.data;

      const rows = (data ?? []) as unknown as {
        id: string;
        title: string | null;
        body: string | null;
        type: string | null;
        created_at: string;
        created_by?: string | null;
        data: { broadcast_id?: string; audience?: string; attempted?: number } | null;
      }[];

      const groups = new Map<string, SentLog>();
      for (const row of rows) {
        const meta = row.data ?? {};
        const key = meta.broadcast_id ?? `legacy:${row.created_at}`;
        const existing = groups.get(key);
        if (existing) {
          existing.delivered += 1;
          continue;
        }
        groups.set(key, {
          id: key,
          at: row.created_at,
          title: row.title ?? "",
          body: row.body ?? "",
          type: row.type ?? "system",
          audience: meta.audience ?? (meta.broadcast_id ? "—" : "Unknown audience"),
          delivered: 1,
          sentBy: row.created_by ?? null,
          legacy: !meta.broadcast_id,
        });
      }

      setLog([...groups.values()]);
    } catch (e) {
      setLog([]);
      setLogError(adminErrorMessage(e, "Could not read the sent history"));
    } finally {
      setLogLoading(false);
    }
  }, []);

  useLoaderEffect(() => loadHistory(), [loadHistory, logRefreshKey]);

  /**
   * Recall one broadcast. Deletes by `broadcast_id` so the exact rows that send
   * wrote are the rows that go — never a time window that could take someone
   * else's message with it. A legacy group has no id to match on, so it is
   * deleted by its exact timestamp instead, and the confirm copy says so.
   *
   * `.select("id")` is what makes the result trustworthy: a delete that matched
   * zero rows is not a recall, and a refused delete must not disappear from the
   * list as though it worked.
   */
  const handleDelete = useCallback(
    async (entry: SentLog) => {
      const appliesTo =
        entry.delivered === 1 ? "1 customer" : `${entry.delivered} customers`;
      const confirmed = window.confirm(
        entry.legacy
          ? `Delete this message from ${appliesTo}?\n\nThis entry has no batch id (it was sent before sends were grouped), so it is matched by its exact timestamp. The message disappears from those customers' inboxes. This cannot be undone.`
          : `Recall this message from ${appliesTo}?\n\nThe message disappears from those customers' inboxes. This cannot be undone.`
      );
      if (!confirmed) return;

      setDeletingId(entry.id);
      try {
        const query = supabase.from("notifications").delete();
        const scoped = entry.legacy
          ? query.eq("created_at", entry.at)
          : query.eq("data->>broadcast_id", entry.id);
        const { data, error } = await scoped.select("id");
        if (error) throw error;

        const removed = data?.length ?? 0;
        if (removed === 0) {
          // Zero rows means RLS refused it or the rows are already gone — either
          // way nothing was recalled, and saying "deleted" would be a lie.
          toastError("Nothing was deleted — the server removed no rows. Reload and check.");
          return;
        }
        success(
          `Recalled from ${removed} customer${removed === 1 ? "" : "s"}.`
        );
        await loadHistory();
      } catch (e) {
        toastError(adminErrorMessage(e, "Could not delete that send"));
      } finally {
        setDeletingId(null);
      }
    },
    [loadHistory, success, toastError]
  );

  const searchCustomers = useCallback(async () => {
    const q = customerSearch.trim();
    if (!q) {
      setCustomerResults([]);
      return;
    }
    setCustomerSearching(true);
    try {
      const { data, error } = await supabase
        .from("admin_customers_view")
        .select("id, full_name, email")
        // `.or()` is its own grammar, not a bound parameter: a comma in a real
        // name ("Hadija, Co") used to open a second, invalid predicate and the
        // search answered 400. Same sanitizer the order/product searches use.
        .or(`full_name.ilike.%${sanitizeOrFilter(q)}%,email.ilike.%${sanitizeOrFilter(q)}%`)
        .limit(15);
      if (error) throw error;
      setCustomerResults((data as CustomerHit[]) || []);
    } catch (e) {
      // A failed search must not leave the PREVIOUS matches on screen under the
      // new query — staff would send to whoever is still listed.
      setCustomerResults([]);
      toastError(adminErrorMessage(e, "Customer search failed"));
    } finally {
      setCustomerSearching(false);
    }
  }, [customerSearch, toastError]);

  /**
   * Insert one notification for one recipient, preferring the live column shape
   * the mobile inbox reads and falling back to the legacy migration shape.
   */
  /* Row builders — preferring the live column shape the mobile inbox reads,
   * with a legacy fallback for schemas the migrations don't carry.
   *
   * The live row carries `data.broadcast_id` so this send is recallable as one
   * unit later. The mobile inbox selects explicit columns and never reads
   * `data`, so this is invisible to customers. */
  const buildLiveRow = useCallback(
    (recipientId: string, broadcastId: string, audienceLabel: string, attempted: number) => ({
      user_id: recipientId,
      title: title.trim(),
      body: body.trim(),
      type,
      read: false,
      created_at: new Date().toISOString(),
      data: { broadcast_id: broadcastId, audience: audienceLabel, attempted },
    }),
    [title, body, type]
  );

  const buildLegacyRow = useCallback(
    (recipientId: string) => ({
      profile_id: recipientId,
      title: title.trim(),
      message: body.trim(),
      type,
      is_read: false,
      channel: "in_app",
      created_at: new Date().toISOString(),
    }),
    [title, body, type]
  );

  const handleSend = useCallback(async () => {
    if (!canSend) {
      toastError("Add a title, a message and pick a recipient.");
      return;
    }
    setSending(true);
    setCapNotice(null);

    // Resolve the recipient set.
    let recipients: string[] = [];
    let audienceLabel = "";
    // Local copy of the cap warning: setState is async, so the log row and the
    // toast below must read the value this send produced, not the render-time one.
    let cappedNote: string | null = null;
    try {
      if (audience === "all") {
        // admin_customers_view is guaranteed staff-readable (the Customers screen
        // uses it), so it's a safer enumeration than guessing profiles RLS.
        // `count: "exact"` reports the TRUE audience next to the capped rows
        // (same head-count convention the badges and settings screen use), so a
        // truncated read can never be shown as "everyone got it".
        const { data, count, error } = await supabase
          .from("admin_customers_view")
          .select("id", { count: "exact" })
          .limit(RECIPIENT_READ_CAP);
        if (error) throw error;
        recipients = (Array.isArray(data) ? (data as { id?: string | null }[]) : [])
          .map((r) => r.id)
          .filter((v): v is string => !!v);

        // A count that didn't come back is NOT "zero customers" — combined with a
        // read that filled the cap it means the audience size is unverified.
        const totalCustomers = typeof count === "number" ? count : null;
        const truncated =
          totalCustomers === null ? recipients.length >= RECIPIENT_READ_CAP : recipients.length < totalCustomers;
        if (truncated) {
          const missed = totalCustomers === null ? null : totalCustomers - recipients.length;
          cappedNote =
            totalCustomers === null
              ? `Broadcast capped read: only the first ${RECIPIENT_READ_CAP} customer ids came back and the total customer count did not, so some customers may not have received this — the audience size is unverified.`
              : `Broadcast capped read: this send covered ${recipients.length} of ${totalCustomers} customers, so ${missed} received nothing. The recipient list stops at ${RECIPIENT_READ_CAP} — this is not a complete broadcast to all customers.`;
          setCapNotice(cappedNote);
          audienceLabel = `All customers (${recipients.length} of ${totalCustomers ?? "?"})`;
        } else {
          audienceLabel = `All customers (${recipients.length})`;
        }
      } else if (audience === "customer") {
        if (!selectedCustomer) throw new Error("Select a customer first.");
        recipients = [selectedCustomer.id];
        audienceLabel = selectedCustomer.full_name || selectedCustomer.email || selectedCustomer.id;
      } else {
        recipients = [profileId.trim()];
        audienceLabel = `Profile ${profileId.trim().slice(0, 8)}…`;
      }
    } catch (e) {
      setSending(false);
      toastError(adminErrorMessage(e, "Couldn't resolve recipients."));
      return;
    }

    if (recipients.length === 0) {
      setSending(false);
      info("There are no customers to send to yet.");
      return;
    }

    // Deliver, batching wide sends so we don't build a single giant statement.
    // PostgREST accepts an array body, so each 200-recipient batch is ONE
    // request instead of 200 individual POSTs. `.select("id")` returns the rows
    // actually written, which is what we count for a delivered/failed tally.
    let delivered = 0;
    let failed = 0;
    let firstError: string | undefined;
    // Every row this send writes carries this id, so the history panel can group
    // the broadcast and recall exactly these rows later.
    const broadcastId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `b-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    // Resolved from the first batch: "live" columns, or "legacy" if the live
    // schema is missing one this project's migrations don't carry.
    let shape: "live" | "legacy" = "live";
    const BATCH = 200;
    try {
      for (let i = 0; i < recipients.length; i += BATCH) {
        const chunk = recipients.slice(i, i + BATCH);
        // Keep this batch on one concrete row type so the typed insert()
        // overload doesn't have to widen a live|legacy union it can't check.
        let rows: NotificationInsertRow[] =
          shape === "live"
            ? chunk.map((id) => buildLiveRow(id, broadcastId, audienceLabel, recipients.length))
            : (chunk.map(buildLegacyRow) as unknown as NotificationInsertRow[]);
        let res = await supabase.from("notifications").insert(rows).select("id");

        // Older schema: flip the shape once and retry this batch in legacy columns.
        if (res.error && shape === "live" && isMissingColumnError(res.error)) {
          shape = "legacy";
          // The one cast: legacy columns are real in the older schema generation,
          // but the client's insert type only ever describes the live one.
          rows = chunk.map(buildLegacyRow) as unknown as NotificationInsertRow[];
          res = await supabase.from("notifications").insert(rows).select("id");
        }

        if (res.error) {
          // A batch insert is atomic: one bad row rejects all 200 and would
          // under-report. Fall back to per-row inserts for JUST this batch so a
          // single bad recipient can't hide the other 199, counting each honestly.
          const perRow = await Promise.all(
            rows.map((row) => supabase.from("notifications").insert(row).select("id"))
          );          for (const r of perRow) {
            if (r.error) {
              failed++;
              if (!firstError) firstError = r.error.message;
            } else delivered += r.data?.length ?? 0;
          }
        } else {
          const n = res.data?.length ?? 0;
          delivered += n;
          const missing = chunk.length - n;
          if (missing > 0) {
            failed += missing;
            if (!firstError) firstError = "Some recipients were rejected by the server.";
          }
        }
      }
    } catch (e) {
      // A request that THREW (a dead transport, not an answered error) used to
      // escape the whole function, leaving the send button spinning forever with
      // no result either way. Count everything we did not account for as failed
      // — an unverified write is never a delivered one.
      if (!firstError) firstError = adminErrorMessage(e, "The send request never completed.");
      const unaccounted = recipients.length - delivered - failed;
      if (unaccounted > 0) failed += unaccounted;
    } finally {
      setSending(false);
    }

    // Re-read from the table rather than pushing a local object: the panel is a
    // report on rows that exist, so it must show the server's answer (including
    // any row a policy silently filtered out) instead of our own tally.
    if (delivered > 0) setLogRefreshKey((k) => k + 1);

    if (failed === 0 && !cappedNote) {
      success(`Sent to ${delivered} recipient${delivered === 1 ? "" : "s"}.`);
      setTitle("");
      setBody("");
    } else if (failed === 0 && cappedNote) {
      // Delivered to every recipient we were ALLOWED to read — which is not the
      // same claim, so it must not print as a clean broadcast.
      success(`Sent to ${delivered} recipient${delivered === 1 ? "" : "s"} — see the capped-read warning above.`);
      setTitle("");
      setBody("");
    } else if (delivered > 0) {
      toastError(
        `${delivered} sent, ${failed} failed${firstError ? `: ${firstError}` : ""}${cappedNote ? " — and the recipient read was capped, see the warning above" : ""}`
      );
    } else {
      // Whole send rejected — almost always a missing INSERT policy.
      toastError(
        firstError
          ? `Send refused: ${firstError}`
          : "Send refused by the server. The notifications INSERT policy may be missing."
      );
    }
    // title/body/type are deliberately NOT listed: buildLiveRow and buildLegacyRow
    // are the only readers of them, and their own useCallback deps already change
    // identity whenever those three change — so this callback is still re-created
    // correctly, without depending on state it never reads itself.
  }, [canSend, audience, selectedCustomer, profileId, buildLiveRow, buildLegacyRow, success, toastError, info]);
  const audienceTabs: { value: Audience; label: string; icon: LucideIcon }[] = useMemo(
    () => [
      { value: "all", label: "All customers", icon: Users },
      { value: "customer", label: "Specific customer", icon: User },
      { value: "id", label: "Profile ID", icon: KeyRound },
    ],
    []
  );

  const filteredLog = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return log.filter(entry => (!historyType || entry.type === historyType) &&
      (!q || [entry.title, entry.body, entry.audience].some(value => value.toLowerCase().includes(q))));
  }, [log, historyQuery, historyType]);
  const audiencePreview = audience === "all" ? "All customers" : audience === "id" ? (profileId.trim() ? "Selected profile ID" : "Choose a profile ID") : (selectedCustomer ? "Selected customer" : "Choose a customer");
  const savedCopies = log.reduce((total, entry) => total + entry.delivered, 0);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Compose, preview and manage messages in the customer mobile inbox"
      />

      <section aria-label="Recent inbox summary" className="grid gap-3 sm:grid-cols-3">
        {[
          ["Message groups loaded", log.length],
          ["Inbox rows loaded", savedCopies],
          ["Channel", "In-app"],
        ].map(([label, value]) => <div key={label} className="rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--admin-text)]">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-[var(--admin-text)]">{typeof value === "number" && (logLoading || logError) ? "—" : value}</p>
        </div>)}
      </section>
      {/* Scope note — what this screen can and cannot do */}
      <div className="flex items-start gap-3 rounded-xl border border-info/25 bg-info/5 px-4 py-3 text-sm text-info dark:border-info/30 dark:bg-info/10">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="leading-relaxed">
          Delivery channel is <strong>in-app</strong> (the mobile inbox), not OS push, SMS or email. Stored inbox copies are not proof of customer reads. The send history below is
          read from the <code>notifications</code> table and deleting an entry removes it from those
          customers&apos; inboxes for real. It shows every notification row, not only the ones sent from
          this screen, and is capped at the {HISTORY_READ_CAP} newest rows — a very large broadcast can
          push older sends out of view.
        </p>
      </div>

      {/* Amber role="status" cap warning — the same one-signal style the list
          screens use (RowCapNotice / PartialJoinNotice) for a truncated read. */}
      {capNotice && <PartialJoinNotice messages={[capNotice]} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Composer */}
        <SectionCard title="New notification" subtitle="What your customers will see">
          <div className="space-y-4">
            <Field label="Title" required>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Eid promotion is live"
                className="admin-input"
                maxLength={120}
              />
            </Field>

            <Field label="Message" required hint={`${body.length}/500 characters`}>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value.slice(0, 500))}
                rows={4}
                placeholder="Write the message shown in the inbox…"
                className="w-full rounded-xl border border-dark-900/10 bg-white px-3.5 py-2.5 text-sm text-dark-900 placeholder:text-dark-900/35 transition-all focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10 dark:border-[var(--admin-border)] dark:bg-[var(--admin-surface)] dark:text-[var(--admin-text)] dark:placeholder:text-[var(--admin-text-faint)]"
              />
            </Field>

            <Field label="Type">
              <select value={type} onChange={(e) => setType(e.target.value)} className="admin-input">
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>

            {/* Audience selector */}
            <div>
              <label className="admin-label">Audience</label>
              <div className="flex flex-wrap gap-1.5">
                {audienceTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = audience === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAudience(tab.value)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                        active
                          ? "border-brand-500 bg-brand-500 text-white"
                          : "border-dark-900/10 bg-white text-dark-900/60 hover:border-dark-900/25 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-400"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Audience-specific inputs */}
            {audience === "all" && (
              <p className="rounded-xl bg-warm-100 px-3 py-2 text-xs text-dark-900/60 dark:bg-dark-800 dark:text-neutral-400">
                Sends to every customer returned by the admin customers view. The recipient read
                stops at {RECIPIENT_READ_CAP} ids — if the audience is larger, a capped-read
                warning appears above and the send is counted as partial, not as all customers.
              </p>
            )}

            {audience === "customer" && (
              <div className="space-y-2">
                {selectedCustomer ? (
                  <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                    <span className="flex items-center gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-300">
                      <Check className="h-4 w-4" />
                      {selectedCustomer.full_name || selectedCustomer.email || selectedCustomer.id}
                    </span>
                    <button
                      onClick={() => setSelectedCustomer(null)}
                      className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dark-900/30 dark:text-neutral-500" />
                        <input
                          value={customerSearch}
                          onChange={(e) => setCustomerSearch(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), searchCustomers())}
                          placeholder="Search by name or email…"
                          className="admin-input pl-9"
                        />
                      </div>
                      <button onClick={searchCustomers} disabled={customerSearching} className="admin-btn-outline h-10">
                        {customerSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                        Search
                      </button>
                    </div>
                    {customerResults.length > 0 && (
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-dark-900/10 dark:border-white/10">
                        {customerResults.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => setSelectedCustomer(c)}
                            className="flex w-full items-center justify-between gap-2 border-b border-dark-900/[0.06] px-3 py-2 text-left text-sm last:border-0 hover:bg-warm-100 dark:border-white/[0.06] dark:hover:bg-white/5"
                          >
                            <span className="truncate font-medium text-dark-900 dark:text-neutral-200">
                              {c.full_name || "Unnamed"}
                            </span>
                            <span className="truncate text-xs text-dark-900/45 dark:text-neutral-500">{c.email || "—"}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {audience === "id" && (
              <Field label="Profile (user) ID" required hint="The recipient's auth uid — same value as notifications.user_id.">
                <input
                  value={profileId}
                  onChange={(e) => setProfileId(e.target.value)}
                  placeholder="e.g. 7c1e…"
                  className="admin-input font-mono"
                />
              </Field>
            )}

            <div className="overflow-hidden rounded-2xl border border-orange-200 bg-orange-50 p-4 text-slate-900">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2"><Smartphone size={17} className="text-orange-700"/><span className="text-xs font-semibold">Mobile inbox preview</span></div>
                <span className="rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-orange-800">Draft</span>
              </div>
              <div className="mx-auto max-w-xs rounded-[1.8rem] border border-orange-200 bg-white p-3 shadow-sm">
                <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-slate-300"/>
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3 text-sm font-semibold"> <Bell size={15} className="text-orange-600"/> Notifications</div>
                <div className="mt-3 rounded-xl border border-orange-100 bg-orange-50 p-3 shadow-sm">
                  <p className="text-[10px] font-semibold text-orange-800">{TYPES.find(t => t.value === type)?.label ?? "Notification"}</p>
                  <p className="mt-1 break-words text-sm font-bold">{title.trim() || "Your message title"}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700">{body.trim() || "Write your message to see it here."}</p>
                </div>
              </div>
              <p className="mt-3 text-center text-xs text-slate-700">Audience: {audiencePreview} · illustrative preview, not sent</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-dark-900/10 bg-white px-2.5 py-1 text-[11px] font-semibold text-dark-900/55 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-400">
                <Megaphone className="h-3.5 w-3.5 text-brand-500" /> In-app channel
              </span>
              <button onClick={handleSend} disabled={!canSend || sending} className="admin-btn-primary">
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {sending ? "Sending…" : "Send notification"}
              </button>
            </div>
          </div>
        </SectionCard>

        {/* Send history — read from the table, recallable for real */}
        <SectionCard
          title="Send history"
          subtitle="Stored inbox copies, newest first. Recall removes saved copies from customer inboxes."
          actions={
            <button
              onClick={() => setLogRefreshKey((k) => k + 1)}
              disabled={logLoading}
              className="admin-btn-outline h-8 px-3 text-xs"
              title="Re-read the sent history"
            >
              {logLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Refresh
            </button>
          }
        >
          <div className="mb-4 flex flex-wrap gap-2">
            <input aria-label="Search message history" placeholder="Search messages or audience" className="admin-input min-w-0 flex-[2_1_150px]" value={historyQuery} onChange={e => setHistoryQuery(e.target.value)} />
            <select aria-label="Filter notification type" className="admin-input min-w-0 flex-[1_1_130px]" value={historyType} onChange={e => setHistoryType(e.target.value)}>
              <option value="">All types</option>{TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <button className="admin-btn-outline" disabled={!historyQuery && !historyType} onClick={() => { setHistoryQuery(""); setHistoryType(""); }}><FilterX size={15}/> Clear</button>
          </div>
          {logLoading && log.length === 0 ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-xl bg-dark-900/[0.04] dark:bg-white/[0.06]"
                />
              ))}
            </div>
          ) : logError ? (
            // A failed read must never wear the empty state's clothes: "no sends
            // yet" would tell staff their broadcasts never happened.
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              <p className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                The sent history could not be read
              </p>
              <p className="mt-1 pl-6 font-mono text-[11px] leading-relaxed">{logError}</p>
              <p className="mt-1 pl-6 text-[11px] leading-relaxed">
                This is a failed read, not an empty history — messages may exist.
              </p>
              <button
                onClick={() => setLogRefreshKey((k) => k + 1)}
                className="admin-btn-outline mt-2 ml-6 h-8 px-3 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </button>
            </div>
          ) : filteredLog.length === 0 ? (
            <EmptyState
              image={EMPTY_IMAGES.generic}
              compact
              title={log.length ? "No matching notifications" : "No notifications found"}
              subtitle={log.length ? "Adjust the filters to see recent stored messages." : "No rows were returned in the recent inbox history."}
            />
          ) : (
            <div className="space-y-3">
              {filteredLog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-dark-900/[0.06] bg-warm-50 p-4 dark:border-white/[0.08] dark:bg-dark-950"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-dark-900 dark:text-neutral-100">{entry.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-dark-900/55 dark:text-neutral-400">{entry.body}</p>
                    </div>
                    <button
                      onClick={() => void handleDelete(entry)}
                      disabled={deletingId === entry.id}
                      className="shrink-0 rounded-lg p-1.5 text-dark-900/40 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:text-neutral-500 dark:hover:bg-rose-500/10"
                      title="Delete this message from the customers' inboxes"
                      aria-label="Delete this notification"
                    >
                      {deletingId === entry.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className="admin-btn-outline text-xs" disabled={sending} onClick={() => { setTitle(entry.title.slice(0,120)); setBody(entry.body.slice(0,500)); setType(TYPES.some(t => t.value === entry.type) ? entry.type : "system"); setAudience("customer"); setSelectedCustomer(null); setCustomerResults([]); setCustomerSearch(""); setProfileId(""); info("Copied to draft. Select a recipient before sending."); }}><Copy size={14}/> Copy to draft</button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-dark-900/50 dark:text-neutral-500">
                    <span className="rounded-full bg-dark-900/[0.06] px-2 py-0.5 font-semibold dark:bg-white/10">
                      {entry.audience}
                    </span>
                    <span>· {new Date(entry.at).toLocaleString()}</span>
                    <span>· {entry.sentBy ? `sent by ${entry.sentBy.slice(0, 8)}…` : "author not recorded"}</span>
                    <span className="font-semibold">
                      · {entry.delivered} {entry.delivered === 1 ? "copy" : "copies"} in the inbox
                    </span>
                    {entry.legacy && (
                      <span className="flex w-full items-start gap-1.5 rounded-lg bg-slate-100 px-2 py-1 text-slate-600 dark:bg-white/5 dark:text-neutral-400">
                        <Info className="mt-0.5 h-3 w-3 shrink-0" />
                        Sent before sends were grouped by batch — this entry is one timestamp, not a
                        verified broadcast, so its count is a time-window match.
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
