import type { LocalOrder } from "@/db";

// One ladder shared by the receipt, history and tracker. The source is the
// latest status, not an event log. Do not infer scan times, ports or payment.
const stages = [
  ["pending", "Awaiting confirmation", "Sugaya xaqiijin"],
  ["confirmed", "Confirmed", "La xaqiijiyay"],
  ["purchasing", "Purchasing", "Iibsigu wuu socdaa"],
  ["purchased", "Purchased", "La iibsaday"],
  ["in_transit_china", "In transit in China", "Ku safraya Shiinaha"],
  ["warehouse", "In warehouse", "Bakhaarka ayuu joogaa"],
  ["inspection", "Inspection", "Baaritaanka"],
  ["consolidated", "Consolidated", "La isku daray"],
  ["shipped", "Shipped", "La soo diray"],
  ["in_transit", "In transit", "Jidka ayuu ku jiraa"],
  ["arrived_somalia", "Arrived in Somalia", "Soomaaliya ayuu yimid"],
  ["customs", "Customs clearance", "Kastamka"],
  ["ready_for_pickup", "Ready for pickup", "Diyaar u ah qaadasho"],
  ["out_for_delivery", "Out for delivery", "Waa la kuu wadaa"],
  ["delivered", "Delivered", "La gaarsiiyay"],
] as const;

type State = Pick<LocalOrder, "status" | "synced" | "sync_issue">;
export function orderLabel(order: State, so: boolean) {
  if (order.status === "cancelled") return so ? "La joojiyay" : "Cancelled";
  if (order.synced === false && !!order.sync_issue) return so ? "Hubi dambiisha" : "Review cart";
  if (order.synced === false) return so ? "Sugaya dirista" : "Waiting to send";
  const stage = stages.find(([key]) => key === order.status);
  return stage ? stage[so ? 2 : 1] : (so ? "Xaalad aan la aqoon" : "Status unavailable");
}

export function buildOrderProgress(order: State, so: boolean) {
  const current = orderLabel(order, so);
  const index = stages.findIndex(([key]) => key === order.status);
  if (index < 0 || order.synced === false)
    return { current, events: [{ status: current, done: false }] };
  // List key milestones plus the current step, without claiming that each
  // delivery visits optional pickup and last-mile handover stops.
  const events = stages.flatMap(([key, en, somali], i) => {
    if (i !== index && !["confirmed", "purchased", "warehouse", "inspection", "shipped", "delivered"].includes(key)) return [];
    return [{ status: so ? somali : en, done: i <= index }];
  });
  return { current, events };
}

export function paidOrderTotal(rows: Pick<LocalOrder, "payment_status" | "total_usd" | "synced" | "status">[]) {
  return rows.reduce((sum, row) =>
    row.synced && row.status !== "cancelled" && ["paid", "confirmed"].includes(row.payment_status)
      ? sum + (Number(row.total_usd) || 0) : sum, 0);
}

export function paymentLabel(status: string, so: boolean) {
  switch (status) {
    case "paid":
    case "confirmed": return so ? "La bixiyay" : "Paid";
    case "pending": return so ? "La sugayo" : "Pending";
    case "failed": return so ? "Waa lagu guuldarraystay" : "Failed";
    case "refunded": return so ? "Lacagtii waa la celiyay" : "Refunded";
    default: return status?.replace(/_/g, " ") || "—";
  }
}

// Only submitted orders have a recorded order value. A pending payment must
// neither inflate the paid total nor make the value of the basket look zero.
export const activeStages = stages.slice(0, -1).map(([key]) => key) as readonly string[];
export function openOrderValue(rows: Pick<LocalOrder, "status" | "synced" | "total_usd">[]) {
  return rows.reduce((cents, order) => {
    const amount = Number(order.total_usd);
    return order.synced && activeStages.includes(order.status) && Number.isFinite(amount) && amount >= 0
      ? cents + Math.round(amount * 100) : cents;
  }, 0) / 100;
}
