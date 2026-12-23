"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useWhatsAppTemplates } from "@/lib/whatsappPublished";
import { waLink } from "@/lib/whatsapp";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
// Lives in src/lib so the transport-vs-genuine-miss rule can be executed by
// `npm run verify:track` — a page component cannot be imported from Node.
import { isTransportError } from "@/lib/track/errors";
import { trackingRefFromSearch } from "@/lib/track/ref";
import AiShipmentConcierge from "@/components/ai/AiShipmentConcierge";
import {
  Search, Package, MessageCircle, CheckCircle2, Circle, Loader2,
  ClipboardCheck, Boxes, Ship, Plane, MapPin, ShieldCheck, Home,
  Truck, CalendarClock, RefreshCw,
} from "lucide-react";


/* ─── Types ──────────────────────────────────────────────────────── */
interface TrackedOrder {
  id: string;
  order_number: string;
  status: string;
  destination_city: string | null;
  shipping_method: string | null;
  payment_status: string | null;
  created_at: string;
  updated_at: string | null;
}

// The guest view contains one current status. The milestones below describe
// the workflow, never individual scans, hub locations or delivery promises.
const STAGES = [
  ["pending", "Order placed", "Dalabka waa la gudbiyay", CheckCircle2],
  ["confirmed", "Order confirmed", "Dalabka waa la xaqiijiyay", ShieldCheck],
  ["purchasing", "Purchasing", "Iibku wuu socdaa", ClipboardCheck],
  ["purchased", "Purchased", "Alaabta waa la iibsaday", ClipboardCheck],
  ["in_transit_china", "On the way to the warehouse", "Waxay u socotaa bakhaarka", Truck],
  ["warehouse", "At the warehouse", "Waxay joogtaa bakhaarka", Package],
  ["inspection", "Quality inspection", "Hubinta tayada", ShieldCheck],
  ["consolidated", "Consolidated", "Alaabta waa la isku geeyay", Boxes],
  ["shipped", "Shipped", "Waa la raray", Truck],
  ["in_transit", "In transit", "Safarka ayay ku jirtaa", Package],
  ["arrived_somalia", "Arrived in Somalia", "Waxay timid Soomaaliya", MapPin],
  ["customs", "Customs clearance", "Kastamka", ClipboardCheck],
  ["ready_for_pickup", "Ready for pickup", "Waa diyaar in la qaato", Package],
  ["out_for_delivery", "Out for delivery", "Waa laguu soo wadaa", Truck],
  ["delivered", "Delivered", "Waa la geeyay", Home],
] as const;

function statusLabel(value: string | null, so: boolean): string {
  if (!value) return "—";
  const labels: Record<string, string> = {
    cancelled: "La joojiyay", paid: "La bixiyay", pending: "Sugaya", unpaid: "Lama bixin",
    refunded: "La soo celiyay", failed: "Fashilmay", confirmed: "La xaqiijiyay",
    rejected: "La diiday", air: "Hawo", sea: "Bad", partial: "Qayb la bixiyay",
  };
  return so && Object.hasOwn(labels, value) ? labels[value]
    : value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/* ─── Page ───────────────────────────────────────────────────────── */

export default function TrackPage() {
  const { locale } = useI18n();
  const support = useWhatsAppTemplates().support[locale];
  const so = locale === "so";
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [searching, setSearching] = useState(false);
  const [notFound, setNotFound] = useState(false);
  // "We could not check" — deliberately not the same state as "no such order".
  const [unreachable, setUnreachable] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  // A shared link must auto-search once. The guard stops a StrictMode remount
  // or a state-driven re-render from firing the same lookup twice.
  const autoRefApplied = useRef<string | null>(null);

  const runSearch = useCallback(async (override?: string) => {
    const ref = (override ?? query).trim();
    if (!ref || searching) return;
    setSearching(true);
    setNotFound(false);
    setUnreachable(false);
    setOrder(null);
    // Set the moment the lookup could not be ANSWERED. `maybeSingle()` returns
    // (null, null) for "no such row", so ANY error here is a failed check —
    // a permission denial, a dropped column, a dead socket. Reporting those as
    // "{so ? "Dalabka lama helin" : "Order not found"}" told a paying customer their order did not exist.
    let sawReadFailure = false;
    try {
      const COLS_LIVE = "id, order_number, status, payment_status, shipping_method, destination_city, created_at, updated_at";
      // Only the live shape exists now: /track reads the guest-tracking VIEW
      // (public.order_tracking_public), not `orders` directly. `orders` RLS only
      // ever allows a signed-in owner or staff, so a guest hitting the table got
      // zero rows and every real tracking number reported "not found". The view
      // exposes non-PII columns only and treats the reference as the bearer token.
      type TrackedRow = TrackedOrder;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
      let row: TrackedRow | null = null;

      const attempt = async (cols: string, col: "order_number") => {
        const request = supabase.from("order_tracking_public").select(cols);
        // Pattern metacharacters in a reference are literal, never a wildcard.
        const filter = /[%_*\\]/.test(ref) ? request.eq(col, ref) : request.ilike(col, ref);
        const { data, error } = await filter.maybeSingle();
        if (error) {
          if (!isTransportError(error)) {
            console.error("[track] lookup failed:", error.message);
          }
          sawReadFailure = true;
          return null;
        }
        return (data as TrackedRow | null) ?? null;
      };

      // A failed read must not trigger the UUID fallback.
      const shapes: Array<[string, "order_number"]> = [
        [COLS_LIVE, "order_number"],
      ];
      for (const [cols, col] of shapes) {
        row = await attempt(cols, col);
        if (row || sawReadFailure) break;
      }

      // Raw UUID fallback (app deep-links share the raw id)
      if (!row && isUuid && !sawReadFailure) {
        const byId = async (cols: string) => {
          const { data, error } = await supabase
            .from("order_tracking_public")
            .select(cols)
            .eq("id", ref)
            .maybeSingle();
          if (error) {
            if (!isTransportError(error)) {
              console.error("[track] lookup failed:", error.message);
            }
            sawReadFailure = true;
            return null;
          }
          return (data as TrackedRow | null) ?? null;
        };
        for (const [cols] of shapes) {
          row = await byId(cols);
          if (row || sawReadFailure) break;
        }
      }

      if (row) {
        setOrder({
          id: row.id,
          order_number: row.order_number ?? "",
          status: row.status,
          destination_city: row.destination_city,
          shipping_method: row.shipping_method,
          payment_status: row.payment_status,
          created_at: row.created_at,
          updated_at: row.updated_at,
        });
        requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "start" }));
      } else if (sawReadFailure) {
        setUnreachable(true);
      } else {
        setNotFound(true);
      }
    } catch {
      // The query never completed. Say so, and let them try again — never tell
      // a customer their order does not exist because the network did.
      setUnreachable(true);
    } finally {
      setSearching(false);
    }
  }, [query, searching]);

  // The shipping page links here with ?ref=<reference>. Read it on mount
  // rather than via useSearchParams so this page stays a static export.
  useEffect(() => {
    const ref = trackingRefFromSearch(window.location.search);
    if (!ref || autoRefApplied.current === ref) return;
    autoRefApplied.current = ref;
    setQuery(ref);
    void runSearch(ref);
  }, [runSearch]);

  const current = STAGES.findIndex(([code]) => code === order?.status);
  const timeline = current === -1 ? [] : STAGES.map(([code, en, somali, icon], index) => ({
    status: so ? somali : en,
    done: index < current || order?.status === "delivered",
    active: index === current && order?.status !== "delivered",
    icon: code === "in_transit" && order?.shipping_method === "sea" ? Ship : icon,
  }));
  const progress = timeline.length ? Math.round(((current + 1) / timeline.length) * 100) : 0;

  return (
    <div className="sf-tracking">
      <section className="sf-track-intro sf-enter">
        <div className="sf-wrap">
          <div className="sf-track-art" aria-hidden="true">
            <svg width="100%" height="100%" viewBox="0 0 500 130" fill="none">
              <path d="M22 105C90 108 126 24 169 56S108 99 164 55Q211 22 260 57" stroke="currentColor"
                strokeDasharray="5 7" strokeWidth="2" strokeLinecap="round" />
              <circle cx="22" cy="105" r="5" fill="currentColor" />
            </svg>
            <Image src="/images/storefront/plane.webp" alt="" width={680} height={453} className="sf-plane" />
          </div>
          <h1 className="sf-title">
            {so ? "Xaggee marayaa " : "Where's my "}<em>{so ? "dalabkaygu?" : "order?"}</em>
          </h1>
          <p className="sf-body">
            {so ? "Geli lambarka dalabka si aad u aragto halka ay marayso shixnaddaadu." : "Enter your order reference for the latest shipment update."}
          </p>
          <form className="sf-search" onSubmit={e => { e.preventDefault(); void runSearch(); }}>
            <Search className="ml-2 size-5 shrink-0 text-dark-500" />
            <input
              autoCapitalize="characters" autoComplete="off" spellCheck={false}
              value={query}
              readOnly={searching}
              onChange={(e) => { setOrder(null); setQuery(e.target.value); setNotFound(false); setUnreachable(false); }}
              placeholder={so ? "Tusaale CS-2026-00125" : "e.g. CS-2026-00125"}
              className="min-w-0 w-full bg-transparent text-base font-medium text-dark-900 outline-none placeholder:text-dark-500"
              aria-label={so ? "Lambarka dalabka" : "Order reference"}
            />
            <button type="submit"
              disabled={searching || !query.trim()}
              className="sf-btn sf-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />}
              {so ? "Raadi" : "Track"}
            </button>
          </form>
          {!order && !searching && !notFound && !unreachable && (
            <p className="mx-auto mt-5 max-w-md text-sm text-dark-500">
              {so ? "Lambarka waxaad ka helaysaa rasiidkaaga ama qaybta Dalabyadayda ee abka." : "Find your reference on your receipt or in My Orders in the app."}
            </p>
          )}
          <AnimatePresence>
            {notFound && !searching && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="status" className="mx-auto mt-6 max-w-md rounded-2xl border border-error/20 bg-error/5 p-4"
              >
                <p className="text-sm font-semibold text-error">{so ? "Dalabka lama helin" : "Order not found"}</p>
                <p className="mt-1 text-xs text-dark-900/55">
                  {so ? "Hubi lambarka dalabka ama nagala soo xiriir WhatsApp." : "No order matches that reference. Double-check it or contact support on WhatsApp."}
                </p>
              </motion.div>
            )}

            {unreachable && !searching && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="status"
                className="mx-auto mt-6 max-w-md rounded-2xl border border-warning/25 bg-warning/5 p-4"
              >
                <p className="text-sm font-semibold text-amber-900">{so ? "Xiriirku wuu go’ay" : "We could not reach the server"}</p>
                <p className="mt-1 text-xs text-dark-900/55">
                  {so ? "Dalabka lama hubin. Hubi internetka oo isku day mar kale." : "We couldn’t check your reference. Check your connection and try again."}
                </p>
                <button
                  onClick={() => { void runSearch(); }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-warning/30 bg-white px-4 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-warning/5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {so ? "Isku day mar kale" : "Try again"}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* ── Result ── */}
      <div ref={resultRef} className="mx-auto max-w-3xl scroll-mt-24 px-4 not-empty:pb-20 sm:px-6">
        {searching && (
          <div role="status" className="flex justify-center py-16">
            <span className="sr-only">{so ? "Raadinta dalabka" : "Checking order"}</span>
            <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
          </div>
        )}

        {order && !searching && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="scroll-mt-24 space-y-5"
          >
            {/* Summary card */}
            <div className="overflow-hidden rounded-3xl border border-dark-900/[0.06] bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-500/10">
                    <Package className="h-5 w-5 text-brand-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="break-all font-mono text-lg font-bold tracking-tight text-dark-900">
                      {order.order_number}
                    </p>
                    <p className="text-xs font-medium text-dark-500">
                      {so ? "La dalbaday" : "Placed"} {new Date(order.created_at).toLocaleDateString(so ? "so-SO" : "en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-brand-500 px-3.5 py-1.5 text-xs font-bold text-dark-900 shadow-sm shadow-brand-500/25">
                  {timeline[current]?.status ?? statusLabel(order.status, so)}
                </span>
              </div>

              {/* Progress */}
              {timeline.length > 0 && <div className="px-6 pb-5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-dark-500">
                  <span>{so ? "Heerka dalabka" : "Order progress"}</span>
                  <span className="text-brand-600">{current + 1} / {timeline.length}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-dark-900/[0.06]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.9, ease: "easeOut", delay: 0.2 }}
                    className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400"
                  />
                </div>
              </div>}

              {/* Facts row */}
              <div className="grid grid-cols-2 gap-px bg-dark-900/[0.05] sm:grid-cols-4">
                {[
                  { label: so ? "Meesha loo wado" : "Destination", value: order.destination_city || "—", icon: MapPin },
                  { label: so ? "Lacagta" : "Payment", value: statusLabel(order.payment_status, so), icon: ShieldCheck },
                  { label: so ? "Rarka" : "Freight", value: statusLabel(order.shipping_method, so),
                    icon: order.shipping_method === "sea" ? Ship : order.shipping_method === "air" ? Plane : Package },
                  { label: so ? "Cusboonaysiintii" : "Last update", value: order.updated_at
                    ? new Date(order.updated_at).toLocaleDateString(so ? "so-SO" : "en-GB", { day: "numeric", month: "short", year: "numeric" })
                    : "—", icon: CalendarClock },
                ].map((f) => (
                  <div key={f.label} className="bg-white p-4">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-dark-500">
                      <f.icon className="h-3 w-3" />
                      {f.label}
                    </p>
                    <p className="mt-1 break-words text-sm font-bold text-dark-900">{f.value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Timeline */}
            {timeline.length > 0 && <div className="rounded-3xl border border-dark-900/[0.06] bg-white p-6 shadow-sm">
              <h2 className="text-sm font-bold uppercase tracking-wider text-dark-500">
                {so ? "Heerarka dalabka" : "Tracking timeline"}
              </h2>
              <div className="mt-5 space-y-0">
                {timeline.map((s, i) => (
                  <motion.div
                    key={s.status}
                    initial={{ opacity: 0, x: -14 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.25 + i * 0.05 }}
                    className="relative flex gap-4 pb-6 last:pb-0"
                  >
                    {/* connector */}
                    {i < timeline.length - 1 && (
                      <span
                        className={`absolute left-[17px] top-9 h-[calc(100%-28px)] w-0.5 rounded ${
                          timeline[i + 1].done ? "bg-brand-500" : "bg-dark-900/[0.08]"
                        }`}
                      />
                    )}
                    {/* node */}
                    <span className="relative z-10 mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center">
                      {s.done ? (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-500 shadow-sm shadow-brand-500/30">
                          <s.icon className="h-4 w-4 text-white" />
                        </span>
                      ) : s.active ? (
                        <>
                          <span className="absolute inline-flex h-9 w-9 rounded-full bg-brand-500/15" />
                          <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-brand-500 bg-white">
                            <s.icon className="h-4 w-4 text-brand-500" />
                          </span>
                        </>
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-dark-900/[0.08] bg-warm-100">
                          <Circle className="h-3 w-3 text-dark-900/25" />
                        </span>
                      )}
                    </span>
                    {/* text */}
                    <div className={`min-w-0 pt-1 ${s.done ? "" : s.active ? "" : "opacity-50"}`}>
                      <p className={`text-sm font-bold ${s.active ? "text-brand-600" : "text-dark-900"}`}>
                        {s.status}
                        {s.active && (
                          <span className="ml-2 rounded-full bg-brand-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-600">
                            {so ? "Hadda" : "Current"}
                          </span>
                        )}
                      </p>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>}

            {/* AI Shipment Concierge */}
            <AiShipmentConcierge orderReference={order.order_number} />

            {/* Support */}
            <div className="flex flex-col items-center justify-between gap-3 rounded-3xl border border-dark-900/[0.06] bg-white p-5 shadow-sm sm:flex-row">
              <p className="text-sm text-dark-900/60">
                {so ? "Su’aal ma ka qabtaa shixnaddan?" : "Questions about this shipment? Our team replies fast."}
              </p>
              <a
                href={waLink(support + "\n\n" + (so ? "Raadraaca dalabka " : "Tracking question for order ") + order.order_number)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#25D366] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#25D366]/25 transition-all hover:bg-[#1fb857] active:scale-[0.97]"
              >
                <MessageCircle className="h-4 w-4" />
                {so ? "La xiriir taageerada" : "Contact support"}
              </a>
            </div>
          </motion.div>
        )}

      </div>
    </div>
  );
}
