import { customerLabels, mobileStages } from "@/lib/admin/mobileOrder";
import type { OrderRefRow } from "@/lib/admin/supabase-data";
import type { Shipment } from "@/types";

export function shipmentOrder(
  shipment: Pick<Shipment, "order_id" | "status">,
  orders: Record<string, OrderRefRow>,
) {
  const id = shipment.order_id;
  if (!id) return null;
  const order = orders[id];
  const status = order?.status ?? "";
  const known = Object.hasOwn(mobileStages, status);
  return {
    reference: order?.order_number || order?.reference || `${id.slice(0, 8)}…`,
    stage: customerLabels(status).stage,
    // A single delivery may be partial. Staff must check the full order.
    review: shipment.status === "delivered" && known && status !== "delivered" && status !== "cancelled",
  };
}
