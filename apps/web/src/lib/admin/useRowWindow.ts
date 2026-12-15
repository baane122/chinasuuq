"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Window a long client-side list so the DOM only ever holds one page of rows.
 *
 * WHY THIS EXISTS
 * The admin lists read up to 1000 rows and render them with a plain
 * `filtered.map(...)` inside an `overflow-x-auto` table. A 1000-row table is
 * 1000 × ~8 cells plus, on these screens, an action button or two per row: ten
 * thousand DOM nodes, every one laid out and painted on each keystroke in the
 * search box. On Payments each row also runs a currency formatter. That is why
 * typing in the filter felt heavy on a loaded board even though the filtering
 * itself is a single `Array.filter`.
 *
 * WHAT IT DOES NOT DO
 * It never touches the data. Filtering, sorting, KPI totals and the CSV export
 * all keep operating on the FULL row set, so a total is still a total and an
 * export is still complete — only the number of rows that reach the DOM is
 * limited. Silently paginating the DATA would make the KPI cards and the export
 * lie, which is a worse bug than the slowness.
 *
 * WHY NOT DataTable
 * `DataTable` already paginates, but these screens render bespoke tables with
 * per-row action buttons, inline status selects and a reconcile mode that needs
 * cross-row selection state, so moving them onto DataTable would be a rewrite of
 * each page's rendering rather than a performance fix. This hook buys the same
 * DOM reduction with a few lines per screen.
 */
export const ROW_WINDOW_SIZES = [50, 100, 250] as const;

export interface RowWindow<T> {
  /** The slice to render. */
  visible: T[];
  /** 1-based first row number shown (0 when the list is empty). */
  rangeStart: number;
  /** Last row number shown (0 when the list is empty). */
  rangeEnd: number;
  /** Rows in the full filtered set — this is what the KPI text should say. */
  total: number;
  /** The page the caller should render as current (never out of range). */
  safePage: number;
  totalPages: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  /** True when the window already holds everything — render no pager at all. */
  isSinglePage: boolean;
}

export function useRowWindow<T>(
  rows: readonly T[],
  { initialPageSize = ROW_WINDOW_SIZES[0] as number } = {}
): RowWindow<T> {
  const [page, setPageRaw] = useState(1);
  const [pageSize, setPageSizeRaw] = useState<number>(initialPageSize);

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  /**
   * Clamp instead of resetting from an effect.
   *
   * When someone types a filter, `total` collapses and the page they were on can
   * stop existing. Resetting `page` inside an effect would paint one frame of an
   * empty table first ("page 9 of 1"), and a flash of "no results" is exactly the
   * failure this project treats as a bug. Deriving the page actually rendered
   * means the first frame after a keystroke is already correct. The stored value
   * is left alone, so clearing the filter returns them to their page.
   */
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;

  const visible = useMemo(
    () => (total <= pageSize ? Array.from(rows) : rows.slice(start, start + pageSize)),
    [rows, start, pageSize, total]
  );

  /** Changing the page size keeps the reader near where they were. */
  const setPageSize = useCallback(
    (size: number) => {
      setPageRaw((current) => Math.floor(((current - 1) * pageSize) / size) + 1);
      setPageSizeRaw(size);
    },
    [pageSize]
  );

  const setPage = useCallback((next: number) => {
    setPageRaw(Math.max(1, next));
  }, []);

  return {
    visible,
    rangeStart: total === 0 ? 0 : start + 1,
    rangeEnd: Math.min(start + pageSize, total),
    total,
    safePage,
    totalPages,
    pageSize,
    setPage,
    setPageSize,
    isSinglePage: totalPages <= 1,
  };
}
