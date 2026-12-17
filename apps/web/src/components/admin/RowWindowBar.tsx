"use client";

import { useId } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ROW_WINDOW_SIZES, type RowWindow } from "@/lib/admin/useRowWindow";

/**
 * Pager for a client-side row window (see useRowWindow).
 *
 * The wording is deliberate: "Showing 1–50 of 312" describes a VIEW window over
 * rows already loaded, which is what it is. It never claims the data itself is
 * paginated — the KPI cards and the CSV export above it still cover all 312.
 *
 * Always allow returning to the smallest window after increasing the size.
 */
export function RowWindowBar<T>({
  win,
  noun = "rows",
}: {
  win: RowWindow<T>;
  /** Plural noun for the count, e.g. "payments". */
  noun?: string;
}) {
  const sizeId = useId();
  if (win.isSinglePage && win.total <= ROW_WINDOW_SIZES[0] && win.pageSize === ROW_WINDOW_SIZES[0]) return null;

  const first = win.rangeStart;
  const last = win.rangeEnd;

  return (
    <div className="row-window flex flex-col items-center justify-between gap-3 border-t border-[var(--admin-border)] px-4 py-3 sm:flex-row">
      <p aria-live="polite" className="text-xs text-[var(--admin-text-muted)]">
        Showing <span className="font-semibold text-[var(--admin-text)]">{first}–{last}</span> of{" "}
        <span className="font-semibold text-[var(--admin-text)]">{win.total}</span> {noun}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <label className="sr-only" htmlFor={sizeId}>
          Rows per page
        </label>
        <select
          id={sizeId}
          value={win.pageSize}
          onChange={(e) => win.setPageSize(Number(e.target.value))}
          className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-2 py-1 text-xs text-[var(--admin-text)]"
        >
          {ROW_WINDOW_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} / page
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => win.setPage(win.safePage - 1)}
          disabled={win.safePage <= 1}
          aria-label="Previous page"
          className="rounded-lg border border-[var(--admin-border)] p-1.5 text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-row-hover)] disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="whitespace-nowrap text-xs text-[var(--admin-text-muted)]">
          Page {win.safePage} / {win.totalPages}
        </span>
        <button
          type="button"
          onClick={() => win.setPage(win.safePage + 1)}
          disabled={win.safePage >= win.totalPages}
          aria-label="Next page"
          className="rounded-lg border border-[var(--admin-border)] p-1.5 text-[var(--admin-text)] transition-colors hover:bg-[var(--admin-row-hover)] disabled:opacity-40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
