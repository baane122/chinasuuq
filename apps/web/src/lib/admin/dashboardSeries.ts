/** The daily rollup returns consecutive calendar days, ending today, capped at 365. */
export interface SalesDay {
  date: string;
  amount: number;
  orders: number;
}

export const daysToRead = (span: number) => span * 2 <= 365 ? span * 2 : span;

export function splitWindows<T extends SalesDay>(series: T[], span: number) {
  const current = series.slice(-span);
  const hasPrevious = series.length === 2 * span && series.every(({ date }, i) =>
    !i || Date.parse(date) - Date.parse(series[i - 1].date) === 86400000);
  return { current, previous: hasPrevious ? series.slice(0, span) : [] };
}

export function changePercent(current: number, previous: number) {
  return previous > 0 ? (current - previous) / previous * 100 : null;
}

/** Smooth between observations without overshooting a peak or going below zero.
 * The horizontal control points keep each segment inside the adjacent values. */
export function trendLine(values: number[], ceiling: number) {
  if (values.length < 2) return "";
  const step = 100 / (values.length - 1);
  const y = (i: number) => 100 - values[i] / ceiling * 100;
  return values.map((_, i) => {
    if (i === 0) return "M0," + y(i);
    if (values.length > 35) return "L" + (step * i) + "," + y(i);
    const mid = step * (i - .5);
    return "C" + mid + "," + y(i-1) + " " + mid + "," + y(i) + " " + step*i + "," + y(i);
  }).join(" ");
}
