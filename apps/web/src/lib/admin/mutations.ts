import { supabase } from "../supabase";

type Entity = "orders" | "warehouse_packages" | "shipments" | "quotes" | "sourcing_requests";
type Patch = Record<string, string | number | boolean | null>;
type Change =
  | { op: "insert"; payload: Patch; id?: never }
  | { op: "update"; id: string; payload: Patch }
  | { op: "delete"; id: string; payload?: never };

// Staff identity, field permissions and audit history are enforced together by
// the database. Never retry a denied action via a direct table write.
export async function mutate(entity: Entity, change: Change) {
  const { data, error } = await supabase.rpc("admin_mutate", {
    p_entity: entity, p_op: change.op, p_id: change.id ?? null,
    p_payload: change.payload ?? {}, p_reason: "Operations console",
  });
  if (error) throw new Error(error.message);
  const row = change.op === "delete" ? data?.before : data?.after;
  if (data?.ok !== true || data.entity !== entity || data.op !== change.op ||
      !data.id || row?.id !== data.id || (change.id && change.id !== data.id)) {
    throw new Error("The server did not confirm this change. Refresh before trying again.");
  }
  return row;
}

export async function updateOrderBatch(ids: string[], status: string) {
  const unique = Array.from(new Set(ids));
  if (!unique.length || unique.length > 500) throw new Error("Select between 1 and 500 orders.");
  const { data, error } = await supabase.rpc("admin_bulk_update", {
    p_entity: "orders", p_ids: unique, p_patch: { status }, p_reason: "Bulk fulfilment update",
  });
  if (error) throw new Error(error.message);
  if (data?.ok !== true || data.entity !== "orders" || !Number.isInteger(data.affected) ||
      data.affected < 0 || data.affected > unique.length) {
    throw new Error("The server did not confirm the batch. Check the order list.");
  }
  return data.affected as number;
}
