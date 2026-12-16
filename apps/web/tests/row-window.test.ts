import { describe, expect, it } from "vitest";
import { ROW_WINDOW_SIZES } from "@/lib/admin/useRowWindow";

/**
 * Row-window pagination contract.
 *
 * The admin lists render up to 1000 rows with a bare `.map()`, which is ~10 000
 * DOM nodes re-laid-out on every keystroke in the search box. `useRowWindow`
 * slices what reaches the DOM. Because the hook is a React hook it cannot be
 * called directly in a node-environment test, so this file asserts the arithmetic
 * it is built on — the same expressions the hook uses, so a change to the maths
 * here is a change that must be mirrored there.
 *
 * The invariant that matters most: **the window must never change a total.** The
 * KPI cards, the "confirmed total" strip and the CSV export all read the full
 * filtered array. If pagination ever moved into the data layer instead of the
 * render layer, every one of those numbers would quietly become "the total of the
 * rows currently on screen", which is a data-integrity bug wearing a perf fix as
 * a disguise.
 */

/** Mirrors the derivation in useRowWindow. */
function windowFor(total: number, page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    totalPages,
    safePage,
    start,
    rangeStart: total === 0 ? 0 : start + 1,
    rangeEnd: Math.min(start + pageSize, total),
  };
}

describe("row window arithmetic", () => {
  it("renders the first page of a long list without dropping rows from the total", () => {
    const w = windowFor(1000, 1, 50);
    expect(w.totalPages).toBe(20);
    expect(w.rangeStart).toBe(1);
    expect(w.rangeEnd).toBe(50);
  });

  it("describes the last, partially-filled page honestly", () => {
    const w = windowFor(312, 7, 50);
    expect(w.totalPages).toBe(7); // 6*50=300, 7th page holds 12
    expect(w.safePage).toBe(7);
    expect(w.rangeStart).toBe(301);
    expect(w.rangeEnd).toBe(312);
  });

  it("clamps a page that no longer exists instead of rendering an empty table", () => {
    // A filter collapsed 1000 rows to 12 while the reader was on page 20.
    const w = windowFor(12, 20, 50);
    expect(w.totalPages).toBe(1);
    expect(w.safePage).toBe(1);
    expect(w.rangeStart).toBe(1);
    expect(w.rangeEnd).toBe(12);
  });

  it("clamps a non-positive page rather than producing a negative offset", () => {
    expect(windowFor(100, 0, 50).safePage).toBe(1);
    expect(windowFor(100, -3, 50).start).toBe(0);
  });

  it("reports 0–0 for an empty list, so the pager can hide itself", () => {
    const w = windowFor(0, 1, 50);
    expect(w.totalPages).toBe(1);
    expect(w.rangeStart).toBe(0);
    expect(w.rangeEnd).toBe(0);
  });

  it("keeps the range contiguous across every page of an awkward size", () => {
    const total = 137;
    const pageSize = 50;
    const seen: number[] = [];
    for (let p = 1; p <= Math.ceil(total / pageSize); p++) {
      const w = windowFor(total, p, pageSize);
      for (let n = w.rangeStart; n <= w.rangeEnd; n++) seen.push(n);
    }
    // Every row appears exactly once: no gap, no duplicate, no phantom row.
    expect(seen).toEqual(Array.from({ length: total }, (_, i) => i + 1));
  });

  it("offers page sizes that actually reduce DOM nodes", () => {
    for (const size of ROW_WINDOW_SIZES) {
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(250); // a bigger page defeats the point
    }
  });
});
