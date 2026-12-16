"use client";
import { useState, useMemo, useCallback, ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  Download,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { downloadCsv, stamp, toCsv } from "@/lib/admin/csv";
import { cn } from "@/lib/utils";
import type { Density } from "@/components/admin/useTablePrefs";

export interface Column<T> {
  key: string;
  label: string;
  render?: (row: T, index: number) => ReactNode;
  className?: string;
  sortable?: boolean;
  hideOnMobile?: boolean;
  /** true = never offered for hiding (e.g. the row's identifying column). */
  fixed?: boolean;
}

/* Client-side page sizes. 25 keeps a screenful; 100 suits bulk review/ops days. */
const PAGE_SIZES = [25, 50, 100] as const;

export function DataTable<T extends { id: string }>({
  columns, data, searchKeys, onRowClick, actions, emptyMessage = "No data found",
  search, hideSearch = false, onSearchChange, density = "comfortable", hiddenKeys, toolbar, exportRows,
}: {
  columns: Column<T>[];
  data: T[];
  searchKeys?: string[];
  onRowClick?: (row: T) => void;
  actions?: ReactNode;
  emptyMessage?: string;
  /** Controlled search: pass both to keep the query in the URL. Omit them and
   *  the table keeps its own local search exactly as it did before. */
  search?: string;
  hideSearch?: boolean;
  onSearchChange?: (value: string) => void;
  density?: Density;
  hiddenKeys?: Set<string>;
  /** Rendered in the toolbar next to the search box (density/column controls). */
  toolbar?: ReactNode;
  /** Override what Export writes (e.g. the page's richer CSV shape). */
  exportRows?: () => void;
}) {
  const [internalSearch, setInternalSearch] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);

  const controlled = onSearchChange !== undefined;
  const searchValue = controlled ? (search ?? "") : internalSearch;
  const setSearchValue = controlled ? onSearchChange! : setInternalSearch;

  const handleSort = useCallback((key: string) => {
    setSortDir(sortKey === key && sortDir === "asc" ? "desc" : "asc");
    setSortKey(key);
    setPage(1);
  }, [sortKey, sortDir]);

  const visibleColumns = useMemo(
    () => (hiddenKeys ? columns.filter((c) => c.fixed || !hiddenKeys.has(c.key)) : columns),
    [columns, hiddenKeys]
  );

  const filtered = useMemo(() => {
    let rows = data;
    if (searchValue && searchKeys?.length) {
      const q = searchValue.toLowerCase();
      rows = rows.filter((row) =>
        searchKeys.some((k) => {
          const val = (row as Record<string, unknown>)[k];
          return typeof val === "string" && val.toLowerCase().includes(q);
        })
      );
    }
    if (sortKey) {
      rows = [...rows].sort((a, b) => {
        const av = (a as Record<string, unknown>)[sortKey];
        const bv = (b as Record<string, unknown>)[sortKey];
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""));
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return rows;
  }, [data, searchValue, searchKeys, sortKey, sortDir]);

  /* ─── Pagination ───────────────────────────────────────────────
   * Purely client-side: it slices `filtered` so sorting, column prefs and the
   * URL-controlled search all keep working untouched. Export below still writes
   * the FULL filtered set (not just this page). */
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  /* Clamping is DERIVED, not stored: a shrink (filter edit, page-size bump)
   * must never leave the view on a page that no longer exists, but writing that
   * back into state from an effect costs a second render pass and leaves one
   * frame showing an empty page. `safePage` is the page actually rendered, and
   * the setter still accepts anything so a later expand returns to the user's
   * page when it is valid again. */
  const safePage = Math.min(Math.max(1, page), totalPages);

  const start = (safePage - 1) * pageSize;
  const paged = useMemo(
    () => filtered.slice(start, start + pageSize),
    [filtered, start, pageSize]
  );
  const rangeStart = total === 0 ? 0 : start + 1;
  const rangeEnd = Math.min(start + pageSize, total);

  const handleExport = useCallback(() => {
    if (exportRows) return exportRows();
    const fields = visibleColumns.filter((column) => column.sortable !== false).map((column) => ({
      header: column.label,
      value: (row: T) => (row as Record<string, unknown>)[column.key],
    }));
    downloadCsv(`export-${stamp()}`, toCsv(fields, filtered));
  }, [filtered, visibleColumns, exportRows]);

  const pad = density === "compact" ? "px-3 py-1.5" : "px-4 py-3";

  return (
    <div className="admin-card overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-[var(--admin-border)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div hidden={hideSearch} className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-text-faint)]" />
          <input
            value={searchValue}
            aria-label="Search table"
            onChange={(e) => { setPage(1); setSearchValue(e.target.value); }}
            placeholder="Search…"
            className="admin-input pl-10"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {actions}
          <button
            onClick={handleExport}
            className="admin-btn-outline h-9 px-3 text-[12.5px]"
            title="Export the filtered rows to CSV"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table data-mobile-rows className={cn("w-full text-left", density === "compact" ? "text-[12.5px]" : "text-[13px]")}>
          <thead>
            <tr className="border-b border-[var(--admin-border)] bg-[var(--admin-surface-2)]">
              {visibleColumns.map((col) => {
                const sorted = sortKey === col.key;
                const canSort = col.sortable !== false;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={sorted ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn(
                      "whitespace-nowrap text-[10.5px] font-bold uppercase tracking-[0.09em] text-[var(--admin-text-faint)]",
                      pad,
                      canSort && "cursor-pointer select-none transition-colors hover:text-[var(--admin-text-muted)]",
                      col.className,
                      col.hideOnMobile && "hidden lg:table-cell"
                    )}
                  >
                    {canSort ? <button type="button" onClick={() => handleSort(col.key)} className="group inline-flex items-center gap-1 uppercase tracking-[inherit]">
                      {col.label}
                      <span
                        className={cn(
                          "transition-opacity",
                          sorted ? "text-brand-500 opacity-100" : "opacity-0 group-hover:opacity-40"
                        )}
                      >
                        {sorted && sortDir === "desc" ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronUp className="h-3 w-3" />
                        )}
                      </span>
                    </button> : col.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--admin-border)]">
            <AnimatePresence initial={false}>
              {paged.map((row, i) => (
                <motion.tr
                  key={row.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: Math.min(i * 0.012, 0.22), duration: 0.2 }}
                  onClick={(event) => {
                    if (!(event.target as Element).closest("button, a, input, select, textarea, label")) onRowClick?.(row);
                  }}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && event.key === "Enter") onRowClick?.(row);
                  }}
                  className={cn(
                    "group/row transition-colors hover:bg-[var(--admin-row-hover)]",
                    onRowClick && "cursor-pointer"
                  )}
                >
                  {visibleColumns.map((col) => (
                    <td data-label={typeof col.label === "string" ? col.label : ""}
                      key={col.key}
                      className={cn(
                        pad,
                        "align-middle text-[var(--admin-text)]",
                        col.className,
                        col.hideOnMobile && "hidden lg:table-cell"
                      )}
                    >
                      {col.render ? col.render(row, i) : String((row as Record<string, unknown>)[col.key] ?? "")}
                    </td>
                  ))}
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
      </div>

      {/* Footer */}
      {total === 0 && (
        <div className="py-12 text-center text-[13px] text-[var(--admin-text-faint)]">{emptyMessage}</div>
      )}
      {total > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-[var(--admin-border)] bg-[var(--admin-surface-2)]/40 px-4 py-2.5 text-[11.5px] text-[var(--admin-text-muted)] sm:flex-row">
          <div className="flex items-center gap-3">
            <span className="admin-num">
              <span className="font-semibold text-[var(--admin-text)]">{rangeStart}–{rangeEnd}</span> of{" "}
              <span className="font-semibold text-[var(--admin-text)]">{total}</span>
            </span>
            <label className="flex items-center gap-1.5">
              <span className="hidden sm:inline">Rows</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="admin-num h-7 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-1.5 text-[11.5px] font-semibold text-[var(--admin-text-muted)] focus:border-brand-500 focus:outline-none"
                aria-label="Rows per page"
              >
                {PAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage(safePage - 1)}
                disabled={safePage <= 1}
                className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[var(--admin-border)] px-2 font-semibold transition-colors hover:bg-[var(--admin-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="admin-num px-2 font-medium">
                Page {safePage} / {totalPages}
              </span>
              <button
                onClick={() => setPage(safePage + 1)}
                disabled={safePage >= totalPages}
                className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-[var(--admin-border)] px-2 font-semibold transition-colors hover:bg-[var(--admin-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Next page"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
