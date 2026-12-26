/** Order profitability is not payment reconciliation. All money is integer cents. */
export const COST_FIELDS = ["supplier_usd", "logistics_usd", "payment_usd", "operations_usd", "credits_usd"] as const;
export type CostField = typeof COST_FIELDS[number];
export type Money = number | string | null;
export type Costs = Record<CostField, Money> & { order_id: string; updated_at?: string };
export type FinanceOrder = { id: string; reference: string | null; status: string; payment_status: string | null;
  currency: string | null; subtotal_usd: Money; service_fee_usd: Money; total_usd: Money; amount_paid_usd: Money; shipping_estimate_usd: Money; created_at: string };
export function cents(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const str = String(value);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(str)) return null;
  const [whole, decimal = ""] = str.split(".");
  const result = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(result) ? result : null;
}
export function tier(goods: number | null) {
  if (goods === null || !Number.isSafeInteger(goods) || goods < 15000) return null;
  const rate = goods <= 50000 ? 8 : goods <= 200000 ? 6 : 5;
  // Split whole dollars and cents so multiplying large valid totals stays exact.
  const commission = Math.floor(goods / 100) * rate + Math.floor(((goods % 100) * rate + 50) / 100);
  return { rate, commission };
}

export function automaticFeeUsd(goods: number) {
  return (tier(cents(goods))?.commission ?? 0) / 100;
}
export function orderProfit(order: FinanceOrder, record?: Costs) {
  // Base table uses explicit USD columns. Null is unknown, not a zero cost.
  const goods = cents(order.subtotal_usd), fee = cents(order.service_fee_usd), total = cents(order.total_usd), paid = cents(order.amount_paid_usd);
  const expected = tier(goods);
  const components = COST_FIELDS.map(key => cents(record?.[key]));
  const cost = components.every(v => v !== null) ? components.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
  const profit = cost !== null && total !== null ? total - cost : null;
  const excluded = ["cancelled","canceled","refunded"].includes(order.status) || order.payment_status === "refunded" || order.payment_status === "failed";
  // Confirmation alone can mean a partial payment, so require the actual amount.
  const realized = !excluded && order.status === "delivered" && order.payment_status === "confirmed" && paid !== null && total !== null && paid >= total && profit !== null;
  return { goods, fee, total, paid, expected, cost, profit, excluded, realized,
    missing: components.filter(v => v === null).length };
}
