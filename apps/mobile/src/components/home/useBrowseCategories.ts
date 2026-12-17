import { useEffect, useMemo, useState } from "react";
import { getCategories } from "@/db";
import {
  buildBrowseCategories,
  browseWithPicks,
  deriveCategoriesFromProducts,
  type BrowseCategory,
} from "@/api/categories";
import { listingMedia, SOMALIA_PICKS, type SomaliaPick } from "@/lib/somaliaPicks";
import type { Category, Product } from "@/types";

export interface BrowseCategoriesState {
  categories: BrowseCategory[];
  picks: SomaliaPick[];
  groups: Map<string, string>;
  /** "table" = real rows, "catalog-text" = fallback vocabulary, "loading". */
  source: "table" | "catalog-text" | "loading";
  /** A categories read that could not be completed (offline fresh device). Never blocks the UI. */
  failed: boolean;
}

export function useBrowseCategories(products: Product[], includePicks = true): BrowseCategoriesState {
  // null = the read is still in flight; [] = it answered with nothing.
  const [rows, setRows] = useState<Category[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    getCategories()
      .then((cats) => {
        if (!active) return;
        setRows(cats);
        // getCategories swallows its own errors and returns the stale cache or
        // []; "failed" only means the UI should not pretend the table is the
        // source of truth when it silently is not.
        setFailed(cats.length === 0);
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return useMemo<BrowseCategoriesState>(() => {
    const hasTable = !!rows?.length;
    const base = hasTable ? buildBrowseCategories(rows, products) : deriveCategoriesFromProducts(products);
    // A published version takes precedence over its quote example. Let a
    // customer open the original listing instead of seeing it twice.
    const listed = new Set(products.map(p => listingMedia(p).pick?.id));
    const picks = includePicks ? SOMALIA_PICKS.filter(item => !listed.has(item.id)) : [];
    return {
      ...browseWithPicks(base, products, picks),
      picks, failed, source: rows === null ? "loading" : hasTable ? "table" : "catalog-text",
    };
  }, [rows, products, failed, includePicks]);
}
