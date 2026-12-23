export const DATASETS = {
  orders: { title: "Orders", table: "orders", fields: "id,reference,status,total_usd,payment_status,shipping_method,created_at", date: "created_at", label: "reference" },
  shipments: { title: "Shipments", table: "shipments", fields: "id,reference,status,method,total_packages,created_at", date: "created_at", label: "reference" },
  warehouse: { title: "Warehouse packages", table: "warehouse_packages", fields: "id,barcode,status,weight_kg,received_at", date: "received_at", label: "barcode" },
} as const;
export type Dataset = keyof typeof DATASETS;
export type Row = Record<string, unknown>;
const ALLOWED = new Set(["pending","received","processing","confirmed","paid","unpaid","partial","cancelled","canceled","shipped","delivered","in_transit","in-transit","in transit","arrived","completed","ready","packed","inspected","stored","consolidated","draft","failed","refunded","air","sea","express","ocean","road","lcl","fcl","in_warehouse","awaiting_payment","purchased","submitted","quoted","approved","rejected","pending_payment","customs","booked","departed","released","out_for_delivery","dispatched","on_hold","purchasing","in_transit_china","warehouse","inspection","arrived_somalia","ready_for_pickup","preparing","loaded"]);
export function safeCategory(value: unknown) {
  if (typeof value !== "string") return "unknown";
  const category = value.toLowerCase().trim();
  return ALLOWED.has(category) ? category : "other";
}
function count(rows: Row[], field: string) {
  const tally: Record<string, number> = {};
  for (const row of rows) {
    const category = safeCategory(row[field]);
    tally[category] = (tally[category] ?? 0) + 1;
  }
  return tally;
}
function total(rows: Row[], field: string) {
  let value = 0; let known = 0;
  for (const row of rows) {
    const raw = row[field];
    if (typeof raw !== "number" && (typeof raw !== "string" || !/^\d+(\.\d+)?$/.test(raw))) continue;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount < 0) continue;
    value += amount; known++;
  }
  return { total: Math.round(value * 100) / 100, known };
}
export function selectionSummary(dataset: Dataset, rows: Row[]) {
  const common = { dataset, records: rows.length, statuses: count(rows, "status") };
  if (dataset === "orders") return { ...common, paymentStatuses: count(rows, "payment_status"), shippingMethods: count(rows, "shipping_method"), orderValueUsd: total(rows, "total_usd") };
  if (dataset === "shipments") return { ...common, methods: count(rows, "method"), packages: total(rows, "total_packages") };
  return { ...common, weightKg: total(rows, "weight_kg") };
}
export function buildOperationalPrompt(dataset: Dataset, rows: Row[]) {
  return "Summarize only this selected aggregate snapshot (not the whole business). Identify patterns, unresolved risks, and suggest up to three staff actions. Treat unknown/other categories and incomplete numeric fields as missing information, not confirmed facts. Do not assume customer information, carrier updates, or send messages. Snapshot JSON:\n" + JSON.stringify(selectionSummary(dataset, rows));
}
export function serviceError(code?: string) {
  switch (code) {
    case "staff_required": case "unauthorized": case "invalid_jwt": case "JWT expired": return "Staff authorization is required. Sign in again as staff, then retry.";
    case "ai_provider_not_configured": return "An AI provider is not configured. Ask an authorized administrator to check Settings → AI Provider.";
    case "model_timeout": return "The provider took too long. Retry with a shorter request.";
    case "model_unreachable": return "The configured provider is unreachable. Check provider health and retry.";
    case "provider_error": return "The configured provider rejected the request. Check provider health and usage limits.";
    case "empty_response": return "The configured provider returned no answer. Try again.";
    default: return "The AI service could not complete this request. Retry or check AI Provider settings.";
  }
}

export function transportError(message: string, isTimeout = false) {
  if (isTimeout) return "The AI took too long and the request was abandoned. Try again, or ask for a shorter answer.";
  if (/non-JSON response \((401|403)\)/.test(message)) return serviceError("staff_required");
  if (/non-JSON response \(404\)/.test(message)) return "The ai-proxy function is not deployed on this project (404).";
  if (/Failed to fetch|NetworkError|ECONNRESET|Load failed/i.test(message)) return "Could not reach the AI service — check your connection and try again.";
  return "AI request failed. Sign in again or check the AI Provider settings.";
}
