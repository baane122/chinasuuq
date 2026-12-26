import { cents, tier } from "@/lib/admin/order-profit";
import { formatUSD } from "@/lib/utils";

/** Blank means automatic. A staff-entered amount, including zero, is explicit. */
export function FeePreview({ goods, manual = "", reset }: {
  goods: number;
  manual?: string;
  reset?: () => void;
}) {
  const amount = cents(goods);
  const standard = tier(amount);
  if (!amount) return null;
  if (!standard) return <p className="text-xs text-[var(--admin-text-muted)]">
    Automatic service fees start at $150 in goods. This draft is below the customer cart minimum.
  </p>;
  const overridden = manual !== "";
  const fee = overridden ? cents(manual) : standard.commission;
  return (
    <div className="rounded-xl border border-orange-500/25 bg-orange-500/5 p-3 text-sm tabular-nums" aria-live="polite">
      <div className="flex flex-wrap justify-between gap-1">
        <span>{overridden ? "Manual fee" : "Service fee · " + standard.rate + "%"}</span>
        <strong>{fee === null ? "—" : formatUSD(fee / 100)}</strong>
      </div>
      <div className="mt-1 flex flex-wrap justify-between gap-1">
        <span>Goods + fee</span>
        <strong>{fee === null ? "—" : formatUSD((amount + fee) / 100)}</strong>
      </div>
      {overridden && reset ? (
        <button type="button" onClick={reset} className="mt-1 min-h-10 text-left text-xs font-bold underline underline-offset-2">
          Use {standard.rate}% on goods · {formatUSD(standard.commission / 100)}
        </button>
      ) : <p className="mt-1 text-xs text-[var(--admin-text-muted)]">One rate applies to all goods. Freight is separate.</p>}
    </div>
  );
}
