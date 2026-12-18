import { expect, test } from "vitest";
import { changePercent, daysToRead, splitWindows, trendLine } from "@/lib/admin/dashboardSeries";

const days = Array.from({ length: 14 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 0, 25 + i)).toISOString().slice(0, 10), amount: i * 2, orders: i,
}));

test("daily comparisons use adjacent calendar windows and export only the selected period", () => {
  expect([1, 7, 30, 90, 365].map(daysToRead)).toEqual([2,14,60,180,365]);
  expect(splitWindows(days, 7)).toEqual({ current: days.slice(7), previous: days.slice(0,7) });
  expect(splitWindows(days.slice(1), 7).previous).toEqual([]);
  expect(splitWindows([days[0], ...days.slice(0,13)], 7).previous).toEqual([]);
  expect(splitWindows([], 7)).toEqual({ current: [], previous: [] });
  expect(changePercent(0, 5)).toEqual(-100);
  expect(changePercent(5, 0)).toBeNull();
  expect(changePercent(150, 100)).toBe(50);
});

test("the chart stays inside the view box at a spike, single day or flat zero", () => {
  expect(trendLine([1], 1)).toBe("");
  expect(trendLine([0,1,0], 1)).toBe("M0,100 C25,100 25,0 50,0 C75,0 75,100 100,100");
  expect(trendLine([0,0], 1)).toMatch(/100,100$/);
});
