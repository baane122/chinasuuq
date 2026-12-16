"use client";
import { cn } from "@/lib/utils";

/**
 * Status pill.
 *
 * Every entry carries a tone (chip classes) AND a dot colour. The dot is what
 * makes a dense table scannable: colour survives peripheral vision, the label
 * needs reading. Dark variants are explicit per tone so a `.dark` toggle
 * restyles pills without a second class map.
 */
const TONE = {
  neutral: {
    chip: "bg-[var(--admin-surface-2)] text-[var(--admin-text-muted)] border-[var(--admin-border)]",
    dot: "bg-[var(--admin-text-faint)]",
  },
  amber: {
    chip: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/12 dark:text-amber-300 dark:border-amber-500/25",
    dot: "bg-amber-500",
  },
  emerald: {
    chip: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/12 dark:text-emerald-300 dark:border-emerald-500/25",
    dot: "bg-emerald-500",
  },
  blue: {
    chip: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/12 dark:text-blue-300 dark:border-blue-500/25",
    dot: "bg-blue-500",
  },
  sky: {
    chip: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/12 dark:text-sky-300 dark:border-sky-500/25",
    dot: "bg-sky-500",
  },
  violet: {
    chip: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/12 dark:text-violet-300 dark:border-violet-500/25",
    dot: "bg-violet-500",
  },
  orange: {
    chip: "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/12 dark:text-orange-300 dark:border-orange-500/25",
    dot: "bg-orange-500",
  },
  brand: {
    chip: "bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-500/12 dark:text-brand-300 dark:border-brand-500/25",
    dot: "bg-brand-500",
  },
  rose: {
    chip: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/12 dark:text-rose-300 dark:border-rose-500/25",
    dot: "bg-rose-500",
  },
} as const;

type ToneName = keyof typeof TONE;

const STATUS_TONES: Record<string, ToneName> = {
  // Order statuses
  draft: "neutral",
  awaiting_payment: "amber",
  pending: "amber",
  paid: "emerald",
  purchasing: "blue",
  purchased: "blue",
  in_transit_china: "sky",
  inspection: "violet",
  arrived_somalia: "orange",
  ready_for_pickup: "emerald",
  in_warehouse: "violet",
  in_transit: "sky",
  customs: "orange",
  out_for_delivery: "brand",
  delivered: "emerald",
  cancelled: "neutral",
  refunded: "rose",
  // Payment statuses
  confirmed: "emerald",
  failed: "rose",
  // Quote statuses
  sent: "blue",
  accepted: "emerald",
  declined: "rose",
  expired: "neutral",
  // Warehouse statuses
  expected: "blue",
  received: "violet",
  inspecting: "amber",
  consolidated: "sky",
  ready: "emerald",
  shipped: "sky",
  // Sourcing
  open: "amber",
  quoted: "blue",
  approved: "emerald",
  rejected: "rose",
  fulfilled: "emerald",
  // Priority
  low: "neutral",
  normal: "sky",
  high: "amber",
  urgent: "rose",
  // General
  active: "emerald",
  inactive: "neutral",
  individual: "sky",
  business: "violet",
  // Shipping modes
  air: "brand",
  sea: "blue",
  land: "amber",
  // Roles
  super_admin: "rose",
  admin: "brand",
  ops: "sky",
  finance: "emerald",
  support: "violet",
  warehouse: "amber",
};

const LABEL_MAP: Record<string, string> = {
  awaiting_payment: "Awaiting Payment",
  in_warehouse: "In Warehouse",
  out_for_delivery: "Out for Delivery",
  in_transit: "In Transit",
  super_admin: "Super Admin",
  bank_transfer: "Bank Transfer",
  premier_wallet: "Premier Wallet",
  usdt: "USDT",
  individual: "Individual",
};

/**
 * A status pill.
 *
 * `status` may be null: view rows genuinely carry nulls (an order with no
 * `shipping_method` yet, a payment with no `method`), and the old `status: string`
 * signature made those callers either lie with a cast or crash — `status.replace`
 * throws on null, which took the whole row down. A null now renders a neutral
 * "—" pill, because "not set yet" is a real, displayable state.
 */
export function StatusBadge({
  status,
  className,
  dot = true,
}: {
  status: string | null | undefined;
  className?: string;
  /** Set false for a bare pill (e.g. inside an already-coloured cell). */
  dot?: boolean;
}) {
  if (!status) {
    return (
      <span
        className={cn(
          "inline-flex items-center rounded-full border border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--admin-text-faint)]",
          className
        )}
      >
        —
      </span>
    );
  }
  const label = LABEL_MAP[status] || status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const tone = TONE[STATUS_TONES[status] ?? "neutral"];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        tone.chip,
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", tone.dot)} />}
      {label}
    </span>
  );
}
