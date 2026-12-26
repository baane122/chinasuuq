// Local-first resilient data repository for ChinaSuuq mobile.
//
// Every read/write goes through here. It tries Supabase first; if the backend
// is unreachable (paused / offline / DNS down), it transparently falls back to
// AsyncStorage so the app stays fully usable. When Supabase comes back online
// the same calls write straight through to the admin mission-control tables.
//
// This is the single source of truth for the screens — they never touch
// supabase or AsyncStorage directly.

import { hasReviewedBasket } from "@/lib/basketPricing";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase, SUPABASE_URL, withDeadline, RPC_DEADLINE_MS } from "@/lib/supabase";
import { getCachedCnyPerUsdSync, subscribeFx } from "@/lib/exchange";
import { unadaptOrder, mapMobileStatusToDb, adaptSourcing, unadaptAddress, adaptAddress, adaptFavorite } from "@/lib/supabase-adapter";
import { partialJoinNotice, runInBatches } from "@/lib/in-batches";

// ---- safe AsyncStorage helpers (never crash the app) ----
const safeGet = async (k: string) => {
  try {
    return await AsyncStorage.getItem(k);
  } catch {
    return null;
  }
};
const safeSet = async (k: string, v: string) => {
  try {
    await AsyncStorage.setItem(k, v);
  } catch {
    /* ignore storage failures */
  }
};
const safeRemove = async (k: string) => {
  try {
    await AsyncStorage.removeItem(k);
  } catch (e) {
    logDbError("safeRemove", e, { key: k });
  }
};

/**
 * Caps for the per-user list reads, so a screen's payload stops growing with the
 * customer's history.
 *
 * Both were written when an account had a handful of rows. On a real account the
 * order/payment reads pulled every order ever placed and the wishlist pulled a
 * FULL product row per favorite — the page got slower for the customer who has
 * used ChinaSuuq the most. 200 matches the cap the order list has always used.
 */
export const ORDER_QUERY_CAP = 200;

export const FAVORITES_QUERY_CAP = 200;

/**
 * Single reporting point for the resilient fallbacks in this repository.
 *
 * The offline-first design deliberately keeps returning cached/empty data
 * instead of throwing — that is what keeps the app usable when the project is
 * paused. What it used to also do was make every failure invisible: an empty
 * admin list, a stale catalog or a silently rejected write looked identical to
 * "there is no data" from the outside, which is exactly how the
 * "Mission Control shows nothing" bug got misdiagnosed as missing rows.
 *
 * So: classify, log with the operation name, and let a genuine network failure
 * flip the cached health flag so the next read skips the 5s reachability probe.
 */
export type DbErrorKind = "network" | "auth" | "conflict" | "schema" | "parse" | "unknown";

export function classifyDbError(error: any): DbErrorKind {
  const msg = String(error?.message ?? error ?? "").toLowerCase();
  if (
    msg.includes("failed to fetch") ||
    msg.includes("networkrequest") ||
    msg.includes("network request") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("abort") ||
    msg.includes("could not connect") ||
    msg.includes("enotfound") ||
    msg.includes("service unreachable")
  ) {
    return "network";
  }
  const code = String(error?.code ?? "");
  if (code === "42501" || code === "23505") {
    return code === "23505" ? "conflict" : "auth";
  }
  if (
    code === "PGRST116" ||
    msg.includes("row-level security") ||
    msg.includes("new row violates row-level") ||
    msg.includes("not authorized") ||
    msg.includes("jwt expired") ||
    msg.includes("invalid api key")
  ) {
    return "auth";
  }
  if (code === "42P01" || code === "42703" || msg.includes("relation") || msg.includes("column") ) {
    return "schema";
  }
  if (msg.includes("json")) return "parse";
  return "unknown";
}

/** Every silent fallback logs once, tagged, at warn level. */
export function logDbError(op: string, error: any, extra?: Record<string, unknown>): void {
  const kind = classifyDbError(error);
  if (kind === "network") {
    // A real transport failure: let the next read go straight to cache.
    cachedOnline = false;
    cachedCheckedAt = Date.now();
  }
  console.warn(
    `[db:${op}] ${kind}` + (extra ? ` ${JSON.stringify(extra)}` : ""),
    String(error?.message ?? error ?? "unknown")
  );
}


export interface BackendState {
  online: boolean;
  checkedAt: number;
}

let cachedOnline: boolean | null = null;
let cachedCheckedAt = 0;
const HEALTH_TTL = 60_000; // re-check every 60s

/**
 * Ping a real table to prove the backend is reachable. Returns true if Supabase
 * is live (any HTTP response that isn't a network/TLS error).
 */
export async function isBackendOnline(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && cachedOnline !== null && now - cachedCheckedAt < HEALTH_TTL) {
    return cachedOnline;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    // Never hardcode the project host here: a paused/renamed project would make
    // every read look "offline" forever while the app itself still worked.
    await fetch(`${SUPABASE_URL}/rest/v1/orders?select=id&limit=1`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    cachedOnline = true; // any response (200/401/404) = project alive
  } catch (e) {
    cachedOnline = false; // network/TLS/DNS failure = unreachable
    logDbError("isBackendOnline", e);
  }
  cachedCheckedAt = now;
  return cachedOnline;
}

/**
 * Force a fresh check (call after a failed write / pull-to-refresh).
 */
export async function refreshBackendState(): Promise<BackendState> {
  const online = await isBackendOnline(true);
  return { online, checkedAt: Date.now() };
}

// =====================================================================
// ORDERS — local-first; production writes go through submit_mobile_order
// =====================================================================
export interface LocalOrderItem {
  id: string;
  /** The source_products uuid when the line came from a real catalog row.
   *  Cart ids (`cart-…`) and WebView capture ids (`web-…`) are not uuids and
   *  are never sent as product_id — order_items.product_id is a uuid column. */
  product_id?: string;
  product_name: string;
  quantity: number;
  price_usd: number;
  line_total_usd?: number;
  /** Which app the customer was actually browsing. Discarding this is why
   *  Mission Control cannot say what was bought where. */
  marketplace?: string;
  source_url?: string;
  image_url?: string;
  /** Unit cost in the marketplace's own currency, at the rate used at add-time. */
  price_cny?: number;
  exchange_rate?: number;
  /** MOQ as displayed when the order was placed; the rule changes constantly. */
  moq?: number;
  variant?: string;
}

export interface LocalOrder {
  id: string;
  reference: string;
  status: string;
  items: LocalOrderItem[];
  total_usd: number;
  shipping_method: "air" | "sea";
  payment_status: string;
  payment_method: string;
  recipient_name: string;
  phone: string;
  city: string;
  address: string;
  /** Free-text carried to production's `notes`; checkout folds the recipient,
   *  phone and payment channel in here because `orders` has no columns for them. */
  notes?: string;
  created_at: string;
  updated_at: string;
  synced: boolean;
  /** A definite server policy rejection is not a network failure. Keep the
   * original selection locally and require the customer to review it. */
  sync_issue?: "minimum_cart" | "price_changed";
  pricing_version?: 2;
  /** Original local receipt identity, retained on successful reconciliation. */
  local_id?: string;
  /** Server receipt once synced. For unsent v2 drafts, the reviewed estimate. */
  subtotal_usd?: number;
  service_fee_usd?: number;
}

const ORDERS_KEY = "chinasuuq-local-orders";

// Legacy rows carry no verified owner. Never expose or submit them on the
// next login. The existing sign-out purge still handles that old key.
const ordersKey = (owner: string) => `${ORDERS_KEY}:${owner}`;

async function orderSession() {
  const { data, error } = await supabase.auth.getSession();
  return error ? null : data.session;
}

async function readOrders(owner: string): Promise<LocalOrder[]> {
  const raw = await AsyncStorage.getItem(ordersKey(owner));
  if (raw == null) return [];
  const rows = JSON.parse(raw);
  // Never overwrite unreadable pending orders with an empty list.
  if (!Array.isArray(rows)) throw new Error("Invalid order cache");
  return rows;
}

export async function getOrders(): Promise<LocalOrder[]> {
  const owner = (await orderSession())?.user.id;
  return owner ? readOrders(owner) : [];
}

// Capture ownership before async work and read inside the write lock. A late
// history refresh must not erase an order placed while the request was active.
let ordersWrite: Promise<unknown> = Promise.resolve();

function mutateOrders<T>(owner: string, fn: (orders: LocalOrder[]) => T): Promise<T> {
  const run = async (): Promise<T> => {
    const orders = await readOrders(owner);
    const result = fn(orders);
    if ((await orderSession())?.user.id !== owner) throw new Error("Order session changed");
    // A full disk must fail an offline checkout, keeping the cart intact.
    await AsyncStorage.setItem(ordersKey(owner), JSON.stringify(orders));
    return result;
  };
  const next = ordersWrite.then(run, run);
  ordersWrite = next.catch(() => {});
  return next;
}

/** Real `orders` columns for single-order reads — same list getOrdersByUser
 *  selects (PostgREST rejects the whole query for one unknown column name). */
const ORDER_COLUMNS =
  "id, reference, status, payment_status, shipping_method, currency, subtotal_usd, service_fee_usd, total_usd, delivery_address, destination_city, notes, created_at, updated_at";

/** Real `order_items` columns, shared by the single-order and list reads. */
const ORDER_ITEM_COLUMNS =
  "id, order_id, product_id, product_name, quantity, unit_price, total_price, unit_price_cny, exchange_rate, moq_at_purchase, variant, variant_name, marketplace_key, source_url, image_url";

/**
 * Optional out-param that says WHY nothing came back.
 *
 * `getOrderById` never throws (a screen must not crash on one bad read), so a
 * bare `null` cannot separate "the server has no such order" from "we could not
 * ask". A customer arriving from orders/[id] has a paid order: showing them
 * "Order Not Found" because OUR read failed is the bug this flag exists to
 * prevent. Callers that pass nothing keep the old behaviour exactly.
 */
export interface OrderLookupState {
  /** True only when no order was found AND the server never answered for this
   *  id (unreachable, or the read errored). A read that completed and returned
   *  no row leaves this false — that genuinely is "no such order here". */
  readFailed: boolean;
}

/**
 * Fetch one order by server uuid OR human reference (CS-…).
 *
 * Supabase first: the local cache only knows what this device wrote, so an
 * order placed on another device — or a row the admin has since moved — must
 * be read from production. Falls back to the local cache when the backend is
 * unreachable or the row is not visible, so offline tracking keeps working.
 */
export async function getOrderById(
  id: string,
  lookup?: OrderLookupState
): Promise<LocalOrder | null> {
  const session = await orderSession();
  if (!session) return null;
  const owner = session.user.id;
  // Did the server ever get asked about this id? Tracked so the caller can tell
  // an unknown answer from a confirmed absence.
  let couldNotAsk = false;
  try {
    if (await isBackendOnline()) {
      // `order_items` is keyed by the server uuid, so when the caller handed us
      // one the item read does not depend on the order read — issue both at
      // once and the detail screen costs the slower round-trip instead of the
      // sum. A CS… reference still has to resolve to a uuid first.
      const isUuid = UUID_RE.test(id);
      const itemsPromise = isUuid
        ? supabase.from("order_items").select(ORDER_ITEM_COLUMNS).eq("order_id", id)
        : null;
      let query = supabase.from("orders").select(ORDER_COLUMNS).limit(1)
        .setHeader("Authorization", `Bearer ${session.access_token}`);
      query = isUuid ? query.eq("id", id) : query.eq("reference", id);
      const { data, error } = await query;
      if (error) {
        // The engine answered, and its answer was "I could not do this read" —
        // still not an answer of "there is no such order".
        couldNotAsk = true;
        logDbError("getOrderById order read", error, { id });
      }
      if (!error && data && data.length > 0) {
        const row = data[0] as any;
        // Same two-query pattern as getOrdersByUser: an embed only resolves if
        // PostgREST detects the FK; a direct select always works.
        const itemsRes = itemsPromise
          ? await itemsPromise
          : await supabase.from("order_items").select(ORDER_ITEM_COLUMNS).eq("order_id", row.id);
        if (itemsRes.error) {
          // Blank lines on a paid order look like the order was emptied. Say
          // which read failed so it is not mistaken for missing data.
          console.warn("[db]", "getOrderById items read failed:", itemsRes.error.message);
        }
        const order = unadaptOrder(
          row,
          !itemsRes.error && itemsRes.data ? (itemsRes.data as any[]) : []
        );
        // Cache it so offline reads and the orders list see the same row.
        if ((await orderSession())?.user.id !== owner) return null;
        return await mutateOrders(owner, (local) => {
          const idx = local.findIndex((o) => o.id === order.id || o.reference === order.reference);
          if (idx < 0) {
            local.unshift(order);
            return order;
          }
          const cur = local[idx];
          local[idx] = {
            ...order,
            local_id: cur.local_id ?? (cur.id.startsWith("local-") ? cur.id : undefined),
            items: itemsRes.error ? cur.items : order.items,
            recipient_name: order.recipient_name || cur.recipient_name,
            phone: order.phone || cur.phone,
            payment_method: order.payment_method || cur.payment_method,
          };
          return local[idx];
        }).catch((error) => {
          logDbError("order detail cache", error);
          return order;
        });
      }
    } else {
      // The reachability probe itself failed: this id was never put to the
      // server, so a cache miss here proves nothing about the order.
      couldNotAsk = true;
    }
  } catch (e: any) {
    couldNotAsk = true;
    console.warn("[db]", "getOrderById remote read — falling back to cache:", e?.message);
  }
  // Cache fallback: offline, guest, or row not visible under this policy.
  if ((await orderSession())?.user.id !== owner) return null;
  const all = await readOrders(owner);
  const cached = all.find((o) => o.id === id || o.local_id === id || o.reference === id) || null;
  if (lookup) lookup.readFailed = couldNotAsk && !cached;
  return cached;
}

/** Fetch orders for a user from Supabase, merged with local cache. */
export async function getOrdersByUser(userId: string): Promise<LocalOrder[]> {
  if (!userId || (await orderSession())?.user.id !== userId) return [];
  let remote: LocalOrder[] = [];
  try {
    if (await isBackendOnline()) {
      // One round trip: `order_items(*)` rides along on the orders SELECT.
      // The embed only resolves when PostgREST detects the FK; if it errors,
      // fall through to the two-query path below, whose direct select on the
      // real column list works whatever the relationship hint says.
      const embedded = await supabase
        .from("orders")
        .select(`${ORDER_COLUMNS}, order_items(*)`)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (!embedded.error && embedded.data) {
        remote = (embedded.data as any[]).map((o) => {
          const { order_items: items, ...row } = o;
          return unadaptOrder(row, Array.isArray(items) ? (items as any[]) : []);
        });
      } else {
        console.warn(
          "[db]",
          "getOrdersByUser embed rejected, retrying with two queries:",
          embedded.error?.message
        );
        // Real columns only: PostgREST rejects a whole SELECT for one unknown
        // name, which is why order history used to always come back empty.
        const { data, error } = await supabase
          .from("orders")
          .select(ORDER_COLUMNS)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(200);
        if (!error && data) {
          const ids = (data as any[]).map((o) => o.id).filter(Boolean);
          const itemsByOrder: Record<string, any[]> = {};
          if (ids.length > 0) {
            // Never one `.in()` with 200 uuids: PostgREST puts that list in the
            // GET request line (~7.4 KB), which gateways reject outright, and
            // the screen would then show paid orders with no lines. Bounded
            // batches keep each request near 1.9 KB. See src/lib/in-batches.ts.
            const joined = await runInBatches<string, any>({
              values: ids,
              query: async (batch) => {
                // Awaited rather than returned: the builder is a thenable
                // PromiseLike, so handing it back would make runInBatches await
                // something it cannot chain, and tsc rejects it.
                const r = await supabase
                  .from("order_items")
                  .select(ORDER_ITEM_COLUMNS)
                  .in("order_id", batch);
                return {
                  data: (r.data as any[] | null) ?? null,
                  error: r.error ? { message: r.error.message } : null,
                };
              },
              onBatchError: (idx, total, message) =>
                console.warn(`[db] order_items batch ${idx}/${total} failed:`, message),
            });
            if (joined.failedBatches) {
              // Not fatal: the list uses items for a preview only, and the
              // detail screen re-reads them per order. Log the scope so a blank
              // preview is traceable to a failed read rather than missing rows.
              console.warn(
                partialJoinNotice("Order line items", joined.failedBatches, joined.batches)
              );
            }
            for (const it of joined.rows) {
              const key = it.order_id as string;
              if (!itemsByOrder[key]) itemsByOrder[key] = [];
              itemsByOrder[key].push(it);
            }
          }
          remote = (data as any[]).map((o) => unadaptOrder(o, itemsByOrder[o.id] || []));
        }
      }
    }
  } catch (e: any) {
    console.warn("[db]", "getOrdersByUser remote read — serving local cache:", e?.message);
  }
  // Merge: prefer remote; a queued order that has since synced shares its
  // reference with the remote row, so dedupe on id AND reference.
  const ids = new Set(remote.map((r) => r.id));
  const refs = new Set(remote.map((r) => r.reference));
  if ((await orderSession())?.user.id !== userId) return [];
  const merge = (rows: LocalOrder[]) => [
    ...remote.map(r => {
      const previous = rows.find(o => o.id === r.id || o.reference === r.reference);
      return { ...r, local_id: previous?.local_id ?? (previous?.id?.startsWith("local-") ? previous.id : undefined) };
    }), ...rows.filter((row) => !ids.has(row.id) && !refs.has(row.reference)),
  ];
  const merged = remote.length === 0 ? await readOrders(userId) :
    await mutateOrders(userId, (orders) => {
      const current = merge(orders);
      orders.splice(0, orders.length, ...current);
      return current;
    }).catch(async (error) => {
      logDbError("order history cache", error);
      return merge(await readOrders(userId).catch(() => []));
    });
  if ((await orderSession())?.user.id !== userId) return [];
  if (merged.some((order) => !order.synced && !order.sync_issue && order.status !== "cancelled")) void syncPendingOrders(userId).catch(() => {});
  return merged;
}

/** Money the server decided for a submitted order. PostgREST numerics arrive
 *  as strings; invalid/negative values are missing, an explicit zero fee is real. */
export interface ServerTotals {
  subtotal_usd?: number;
  service_fee_usd?: number;
  total_usd?: number;
  reference?: string;
}

function serverMoney(v: unknown, allowZero = false): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && (allowZero ? n >= 0 : n > 0) ? n : undefined;
}

/** Read the submit_mobile_order money echo ({subtotal_usd, service_fee_usd,
 *  total_usd, service_fee_pct, cny_per_usd}) with numeric-string guards. */
function readServerTotals(data: unknown): ServerTotals {
  const d = (data ?? {}) as Record<string, unknown>;
  const totals: ServerTotals = {};
  const subtotal = serverMoney(d.subtotal_usd);
  const fee = serverMoney(d.service_fee_usd, true);
  const total = serverMoney(d.total_usd);
  if (subtotal !== undefined) totals.subtotal_usd = subtotal;
  if (fee !== undefined) totals.service_fee_usd = fee;
  if (total !== undefined) totals.total_usd = total;
  if (typeof d.reference === "string" && d.reference) totals.reference = d.reference;
  return totals;
}

/** Stamp the server's numbers onto a stored order so every screen that later
 *  reads it (success, order detail) confirms what was actually billed, not
 *  what the phone previewed. Missing echo fields keep the preview value. */
function applyServerTotals(order: LocalOrder, totals: ServerTotals): LocalOrder {
  return {
    ...order,
    reference: totals.reference ?? order.reference,
    subtotal_usd: totals.subtotal_usd ?? order.subtotal_usd,
    service_fee_usd: totals.service_fee_usd ?? order.service_fee_usd,
    total_usd: totals.total_usd ?? order.total_usd,
  };
}

/** Result contract shared with checkout and the offline-sync screens:
 *  - ok:false           → nothing was stored anywhere; show the error, keep the cart.
 *  - ok:true stored:    → the row is in production under this (server uuid) id.
 *  - ok:true queued:    → saved on this device with synced:false, retryable via
 *                         syncPendingOrders(); the id is a device-local id.
 *  `totals` is the server-decided money for the stored path. */
export interface CreateOrderResult {
  ok: boolean;
  id?: string;
  stored?: boolean;
  error?: string;
  totals?: ServerTotals;
}

/** The line payload the RPC normalises into order_items. */
function buildRpcItems(order: LocalOrder) {
  return (order.items || []).map((it) => ({
    product_id: it.product_id && UUID_RE.test(it.product_id) ? it.product_id : null,
    product_name: it.product_name || "",
    quantity: Math.max(1, Math.floor(it.quantity) || 1),
    unit_price_usd: it.price_usd ?? 0,
    unit_price_cny: it.price_cny ?? null,
    exchange_rate: it.exchange_rate ?? null,
    marketplace_key: it.marketplace ?? null,
    source_url: it.source_url ?? null,
    image_url: it.image_url ?? null,
    moq: it.moq ?? null,
    variant: it.variant ?? null,
  }));
}

/** Only older, already queued drafts use the legacy fee contract. A v2
 * order must never fall through to the scalar endpoint, even on timeout. */
async function submitMobileOrderRpc(
  order: LocalOrder, owner: string
): Promise<{ id: string | null; error: string | null; totals: ServerTotals; minimumRejected?: boolean; priceRejected?: boolean }> {
  const session = await orderSession();
  if (!session || session.user.id !== owner) {
    return { id: null, error: "Order session changed", totals: {} };
  }
  // Pin this write to the initiating session even if the account changes
  // between building the RPC and dispatching the request.
  // A placed order must resolve: without a deadline a stalled socket leaves
  // checkout on "Placing order…" with the customer's money already committed.
  const tiered = order.pricing_version === 2;
  if (tiered && !hasReviewedBasket(order)) {
    return { id: null, error: "ChinaSuuq: basket price changed, review before submitting", totals: {}, priceRejected: true };
  }
  const payload = {
    p_reference: order.reference,
    p_shipping_method: order.shipping_method || null,
    p_delivery_address: order.address || null,
    p_destination_city: order.city || null,
    p_notes: order.notes || null,
    p_items: buildRpcItems(order),
  };
  const rpc = tiered
    ? supabase.rpc("submit_mobile_order_v2", {
        ...payload,
        p_expected_goods_cents: Math.round(order.subtotal_usd! * 100),
        p_expected_fee_cents: Math.round(order.service_fee_usd! * 100),
        p_expected_total_cents: Math.round(order.total_usd * 100),
      })
    : supabase.rpc("submit_mobile_order", { ...payload, p_service_fee_pct: null });
  const { data, error } = await withDeadline(
    rpc.setHeader("Authorization", `Bearer ${session.access_token}`),
    RPC_DEADLINE_MS,
    tiered ? "submit_mobile_order_v2" : "submit_mobile_order"
  );
  if (error) return {
    id: null, error: error.message || "Could not place the order.", totals: {},
    priceRejected: tiered && error.code === "22023" && error.message?.includes("review before submitting"),
    minimumRejected: error.code === "22023" && error.message === "ChinaSuuq: minimum merchandise cart is $150 USD, excluding fees and shipping",
  };
  const id = (data as any)?.id;
  if (!id || typeof id !== "string") return { id: null, error: "The server did not return an order id.", totals: {} };
  // The echo's money is the truth of what was billed; it may legitimately
  // differ from the phone's preview (the rate can move between the two).
  return { id, error: null, totals: readServerTotals(data) };
}

/**
 * Place an order.
 *
 * Signed in + online → stored in production through submit_mobile_order (the
 * only path that can write order_items). A signed-in user who is offline
 * may queue an order. The caller captures the owner before validation.
 */
export async function createOrder(
  draft: Omit<LocalOrder, "id" | "synced">, userId: string
): Promise<CreateOrderResult> {
  if (!userId || (await orderSession())?.user.id !== userId) {
    return { ok: false, error: "Sign in again to place this order." };
  }
  if (draft.pricing_version !== 2 || !hasReviewedBasket(draft)) {
    return { ok: false, error: "ChinaSuuq: basket price changed, review before submitting" };
  }
  if (await isBackendOnline()) {
    const order: LocalOrder = { ...draft, id: "", synced: true };
    const { id, error, totals } = await submitMobileOrderRpc(order, userId);
    if (error || !id) return { ok: false, error: error || "Could not place the order." };
    order.id = id;
    const stored = applyServerTotals(order, totals);
    // Once confirmed remotely, a cache failure must never invite a second order.
    await mutateOrders(userId, (orders) => { orders.unshift(stored); })
      .catch((error) => logDbError("cache placed order", error));
    return { ok: true, id, stored: true, totals };
  }

  const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const order: LocalOrder = { ...draft, id, synced: false };
  try {
    await mutateOrders(userId, (orders) => { orders.unshift(order); });
  } catch (error) {
    logDbError("queue order", error);
    return { ok: false, error: "Unable to save this order on the device." };
  }
  return { ok: true, id, stored: false };
}

/**
 * Retry every queued (synced:false) order. Returns the number stored.
 *
 * Single-flight: the orders screen launches this un-awaited on every read, so a
 * second pass starting before the first finished re-submitted the SAME queued
 * orders — duplicate production rows for one customer order. Each attempt now
 * also carries a deadline (a stalled socket used to hang the whole queue
 * behind it), and the local writes are one mutation instead of one per order.
 */
type ReconciledOrder = { id: string; reference: string; status: string; payment_status: string; totals: ServerTotals };

/** A timeout does not prove the server rejected the order. Look up the same
 * customer/reference first; a failed check is unknown, not permission to retry. */
async function reconcilePendingReference(order: LocalOrder, owner: string): Promise<ReconciledOrder | null | undefined> {
  const session = await orderSession();
  if (!session || session.user.id !== owner || !order.reference) return undefined;
  const { data, error } = await withDeadline(
    supabase.from("orders").select("id, reference, status, payment_status, subtotal_usd, service_fee_usd, total_usd")
      .eq("user_id", owner).eq("reference", order.reference).limit(1)
      .setHeader("Authorization", `Bearer ${session.access_token}`),
    RPC_DEADLINE_MS, "reconcile mobile order reference",
  );
  if (error || !Array.isArray(data)) return undefined;
  cachedOnline = true;
  cachedCheckedAt = Date.now();
  if (!data.length) return null;
  const row = data[0];
  if (!row?.id || row.reference !== order.reference) return undefined;
  return { id: row.id, reference: row.reference, status: row.status, payment_status: row.payment_status, totals: readServerTotals(row) };
}

const syncInFlight = new Map<string, Promise<number>>();

export function syncPendingOrders(userId: string): Promise<number> {
  const current = syncInFlight.get(userId);
  if (current) return current;
  const run = async (): Promise<number> => {
    if (!userId || (await orderSession())?.user.id !== userId) return 0;
    // Finish any local cancellation that claimed the write queue first.
    await ordersWrite;
    const pending = (await readOrders(userId)).filter((o) => !o.synced && !o.sync_issue && o.status !== "cancelled");
    if (pending.length === 0) return 0;
    const synced = new Map<string, { id: string; totals: ServerTotals; status?: string; payment_status?: string }>();
    const review = new Map<string, LocalOrder["sync_issue"]>();
    for (const order of pending) {
      try {
        // submitMobileOrderRpc already carries its own deadline, so one stalled
        // socket can no longer hold the rest of the queue behind it.
        // v2 locks the reference and verifies the complete request before
        // returning a stored result, even if the exchange rate has moved.
        const existing = order.pricing_version === 2 ? null : await reconcilePendingReference(order, userId);
        if (existing === undefined) continue;
        if (existing) { synced.set(order.id, existing); continue; }
        const { id, error, totals, minimumRejected, priceRejected } = await submitMobileOrderRpc(order, userId);
        if (priceRejected) { review.set(order.id, "price_changed"); continue; }
        if (minimumRejected) {
          // A previous attempt may have reached the server before the minimum
          // went live. Check again before marking the draft unsent/terminal.
          const accepted = await reconcilePendingReference(order, userId);
          if (accepted) synced.set(order.id, accepted);
          else if (accepted === null) review.set(order.id, "minimum_cart");
          continue;
        }
        if (!id || error) continue;
        synced.set(order.id, { id, totals });
      } catch (e) {
        logDbError("syncPendingOrders", e);
      }
    }
    if (synced.size === 0 && review.size === 0) return 0;
    await mutateOrders(userId, (orders) => {
      for (const row of orders) {
        const saved = synced.get(row.id);
        if (saved && !row.synced) Object.assign(row, applyServerTotals({
          ...row, local_id: row.local_id ?? row.id, id: saved.id, synced: true, sync_issue: undefined,
          status: saved.status ?? row.status, payment_status: saved.payment_status ?? row.payment_status,
        }, saved.totals));
        else if (review.has(row.id) && !row.synced && row.status !== "cancelled") row.sync_issue = review.get(row.id);
      }
    });
    return synced.size;
  };
  const flight = run().finally(() => { syncInFlight.delete(userId); });
  syncInFlight.set(userId, flight);
  return flight;
}

export async function updateOrderStatus(
  id: string,
  status: string
): Promise<{ ok: boolean; remote: boolean; error?: string }> {
  const session = await orderSession();
  if (!session) return { ok: false, remote: false, error: "Sign in required" };
  const orders = await readOrders(session.user.id);
  const current = orders.find((o) => o.id === id);
  if (!current) {
    return { ok: false, remote: false, error: "Order not found on this device." };
  }

  // A queued `local-…` id has no production row to move (yet). For stored
  // orders the remote update goes first: if it fails we do NOT rewrite the
  // local copy, so the list never shows a status the admin has never seen.
  if (!current.synced && !UUID_RE.test(id)) {
    if (status !== "cancelled" || !id.startsWith("local-")) {
      return { ok: false, remote: false, error: "Refresh your orders before making changes." };
    }
    // A sync that already read this order may be submitting it. Do not
    // promise a cancellation while the server outcome is unknown.
    return mutateOrders(session.user.id, (local) => {
      const queued = local.find((row) => row.id === id && !row.synced);
      if (!queued || syncInFlight.has(session.user.id)) {
        return { ok: false, remote: false, error: "Order syncing. Refresh your orders and try again." };
      }
      queued.status = "cancelled";
      queued.updated_at = new Date().toISOString();
      return { ok: true, remote: false };
    });
  }
  let remote = false;
  if (UUID_RE.test(id)) {
    try {
      if (await isBackendOnline()) {
        const { data: written, error } = await supabase
          .from("orders")
          .update({ status: mapMobileStatusToDb(status), updated_at: new Date().toISOString() })
          .setHeader("Authorization", `Bearer ${session.access_token}`)
          .eq("id", id)
          .select("id");
        if (error) return { ok: false, remote: false, error: error.message };
        // A refused update answers 204 with zero rows and no error; the local
        // copy must not move to a status the server never accepted.
        if (!written || written.length === 0) {
          return { ok: false, remote: false, error: "The server changed no rows — the order status was not saved." };
        }
        remote = true;
      }
    } catch (e: any) {
      return { ok: false, remote: false, error: e?.message };
    }
  }

  if (!remote) return { ok: false, remote: false, error: "Connect to the internet and retry. No change was confirmed." };
  await mutateOrders(session.user.id, (local) => {
    const idx = local.findIndex((o) => o.id === id);
    if (idx >= 0) local[idx] = { ...local[idx], status, updated_at: new Date().toISOString() };
  });
  return { ok: true, remote };
}

// =====================================================================
// PRODUCTS — real products, local cache + Supabase `source_products` table
// (matches the web admin's Products CRUD table)
// =====================================================================
import type { Product, Category, ProductCuration } from "@/types";
const PRODUCTS_KEY = "chinasuuq-local-products";

/**
 * The catalog cache is a JSON envelope `{ rows, fetchedAt }`. The envelope is
 * what adds the TTL: before this the device served its AsyncStorage catalog
 * FOREVER when the 5-minute-old row was a month old, because getProducts() only
 * ever went remote when the cache was empty. Legacy payloads (a bare array, the
 * old format) are read as fetchedAt=0 — i.e. instantly stale, refreshed on the
 * next read, but still served if the refresh fails, so an offline device never
 * loses its catalog.
 */
interface ProductCacheEnvelope {
  rows: Product[];
  fetchedAt: number;
}

/** A cached catalog younger than this is served without touching the network. */
export const CATALOG_TTL_MS = 5 * 60_000;
/** Categories change when staff add one; an hour is invisible and keeps offline reads fast. */
const CATEGORIES_TTL_MS = 60 * 60_000;

/**
 * THE ONE RATE, APPLIED HERE.
 *
 * `price_usd_estimated` in `source_products` is a snapshot: it was computed by
 * whoever imported the row, at whatever the rate was that day. The admin's
 * Settings → Currency number is the only live authority, so the dollar figure a
 * customer sees is always re-derived from the yuan figure (`price_cny_min`),
 * never taken from the cached column. Products with no yuan figure (a curated
 * USD-native listing) keep their stored dollar amount — dividing by the CNY rate
 * would turn $5 into $0.75.
 *
 * Rounding happens only at display; here we keep full precision and let the
 * cent-level rounding stay in the components.
 */
function withLivePrice<T extends { price_cny_min?: number; price_usd_estimated?: number }>(p: T): T {
  const cny = Number(p.price_cny_min);
  if (!Number.isFinite(cny) || cny <= 0) return p;
  const usd = cny / snapshotCnyPerUsd();
  if (!Number.isFinite(usd) || usd <= 0) return p;
  return { ...p, price_usd_estimated: usd };
}

/**
 * The product cache is JSON, so it holds dollar figures frozen at sync time.
 * Re-price it whenever the admin's rate lands (boot warm, app focus, pull to
 * refresh) and persist the result, so the next read on any screen — detail,
 * search, wishlist, cart, orders — shows the live rate rather than a stale one.
 */
async function repriceProductCache(): Promise<void> {
  const cached = await readProductCache();
  if (!cached || cached.rows.length === 0) return;
  const next = cached.rows.map(withLivePrice);
  const changed = next.some((p, i) => p.price_usd_estimated !== cached.rows[i]?.price_usd_estimated);
  if (changed) await writeProductCache(next);
}

// One module-level subscription: the FX store is the only rate source, and this
// is the only place the product snapshot is rewritten from it.
subscribeFx(() => {
  void repriceProductCache();
});

/**
 * Live declares `price_cny_min NUMERIC NOT NULL DEFAULT 0`, so 0 is the column's
 * own word for "nobody priced this" — the same absence as NULL. Carrying it
 * through renders a real product as free on every screen.
 */
function positiveOr(value: number | null): number | null {
  return value !== null && value > 0 ? value : null;
}

/**
 * Read the catalog cache envelope. `null` means "this device has never held a
 * catalog" — distinct from an envelope whose rows are empty. Accepts the legacy
 * bare-array payload (no TTL existed) as fetchedAt 0, so it is stale-but-served
 * rather than silently dropped on the first read after this deploy.
 */
async function readProductCache(): Promise<ProductCacheEnvelope | null> {
  const raw = await safeGet(PRODUCTS_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return { rows: parsed as Product[], fetchedAt: 0 };
    if (parsed && Array.isArray(parsed.rows)) {
      return { rows: parsed.rows as Product[], fetchedAt: Number(parsed.fetchedAt) || 0 };
    }
    return null;
  } catch (e) {
    logDbError("readProductCache", e);
    return null;
  }
}

async function writeProductCache(rows: Product[]): Promise<void> {
  await safeSet(PRODUCTS_KEY, JSON.stringify({ rows, fetchedAt: Date.now() }));
}

/**
 * Give every product whose row carries only the FK a readable category NAME.
 *
 * WHY: `source_products.category` is the free-text column every browse surface
 * still matches on, and it is empty on rows wired through `category_id` alone
 * (the admin form writes both, the import writes both, but a row synced from an
 * older importer carries only the FK). Those products rendered "uncategorised",
 * fell out of every category chip, and — because `productInCategory` needs one
 * of the two — could not be found by browsing at all.
 *
 * The `categories` table is read from its own cache, so this costs no network
 * call on the common path and simply leaves the row alone when the table has
 * never been read (the caller still gets its products).
 */
async function fillCategoryNamesFromCache(rows: Product[]): Promise<Product[]> {
  if (rows.length === 0) return rows;
  const missing = rows.some((p) => p.category_id && !(p.category || "").trim());
  if (!missing) return rows;
  const cache = await readCategoryCache();
  if (!cache || cache.rows.length === 0) return rows;
  const byId = new Map(cache.rows.map((c) => [c.id, c]));
  return rows.map((p) => {
    if (!p.category_id || (p.category || "").trim()) return p;
    const cat = byId.get(p.category_id);
    const name = cat?.name_en || cat?.name_so || cat?.slug || "";
    return name ? { ...p, category: name } : p;
  });
}

/** Where the rows a catalogue read answered with actually came from. */
export type ProductSource = "live" | "cache" | "unavailable";

export interface ProductRead {
  products: Product[];
  /**
   * `unavailable` means the network read did not answer AND there was no cache
   * to fall back on — the only case where `products` is empty because nothing
   * could be read. Screens must render that as a retry, not as "no stock".
   */
  source: ProductSource;
}

/** Shared catalogue reads for concurrent readers (home + trending hydrate + search). */
let productsInFlight: Promise<ProductRead> | null = null;

async function loadProducts(force: boolean): Promise<ProductRead> {
  const cached = await readProductCache();
  const fresh =
    cached !== null && Date.now() - cached.fetchedAt < CATALOG_TTL_MS;

  // Fresh cache wins the round — same instant paint as always.
  if (!force && fresh && cached) {
    const live = await fillCategoryNamesFromCache(cached.rows.map(withLivePrice));
    // Persist only when the live rate actually moved a figure.
    if (live.some((p, i) => p.price_usd_estimated !== cached.rows[i]?.price_usd_estimated)) {
      await writeProductCache(live);
    }
    return { products: live, source: "cache" };
  }

  // Stale or empty (or an explicit refresh): try Supabase, but a failed
  // network read MUST fall through to the stale cache — that is the whole
  // offline-first contract. A stale month-old row is better than a blank
  // shop, and the next successful sync replaces it wholesale.
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase.from("source_products").select("*").limit(200);
      if (!error && data && data.length) {
        const mapped = await fillCategoryNamesFromCache(data.map((p: any) => mapRowToProduct(p)));
        await writeProductCache(mapped);
        return { products: mapped, source: "live" };
      }
      if (error) logDbError("getProducts", error);
    }
  } catch (e) {
    logDbError("getProducts", e);
  }

  // The refresh did not answer: serve the stale cache (repriced), never [].
  if (cached && cached.rows.length > 0) {
    return {
      products: await fillCategoryNamesFromCache(cached.rows.map(withLivePrice)),
      source: "cache",
    };
  }
  return { products: [], source: "unavailable" };
}

function readCatalogue(force = false): Promise<ProductRead> {
  if (productsInFlight) return productsInFlight;
  const run = loadProducts(force);
  productsInFlight = run;
  return run.finally(() => {
    productsInFlight = null;
  });
}

export async function getProducts(force = false): Promise<Product[]> {
  return (await readCatalogue(force)).products;
}

/**
 * Same read, but tells the caller whether an EMPTY list means "the shop has no
 * stock" or "nothing could be read". Screens that render a retry card need this;
 * everything that just paints rows keeps using getProducts().
 */
export async function getProductsResult(force = false): Promise<ProductRead> {
  return readCatalogue(force);
}

/**
 * Rows the local catalog actually holds for a category text value — used by the
 * browse surfaces as the FALLBACK vocabulary when the `categories` table read
 * returns nothing (offline on a fresh device, or a blocked table). Never the
 * old hardcoded chip list: these are the values products really carry.
 */
export async function getDistinctProductCategories(): Promise<string[]> {
  const all = await getProducts();
  const set = new Set<string>();
  for (const p of all) {
    const t = (p.category || "").trim();
    if (t) set.add(t);
  }
  return Array.from(set).sort();
}

// =====================================================================
// CATEGORIES — the real `categories` table (12 live rows), local-first
// =====================================================================
/**
 * Same envelope shape as the product cache: `{ rows, fetchedAt }`. Categories
 * are quasi-static staff data, so the TTL is an hour rather than five minutes.
 * The list query is the exact column set of the live table (verified against
 * production PostgREST 2026-10-16; see apps/web/supabase/migrations/
 * 202610161301_category_wiring.sql for WHY `name` alone is not enough).
 */
const CATEGORIES_KEY = "chinasuuq-local-categories";
const CATEGORY_COLUMNS = "id,name_en,name_so,slug,icon,image_url,parent_id,sort_order,is_active";

interface CategoryCacheEnvelope {
  rows: Category[];
  fetchedAt: number;
}

async function readCategoryCache(): Promise<CategoryCacheEnvelope | null> {
  const raw = await safeGet(CATEGORIES_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.rows)) {
      return { rows: parsed.rows as Category[], fetchedAt: Number(parsed.fetchedAt) || 0 };
    }
    return null;
  } catch (e) {
    logDbError("readCategoryCache", e);
    return null;
  }
}

/** Coerce one row without trusting any column — the browse chips must not crash on a half-written row. */
function mapRowToCategory(r: any): Category {
  const sort = Number(r?.sort_order);
  return {
    id: String(r?.id ?? ""),
    name_en: typeof r?.name_en === "string" && r.name_en.trim() ? r.name_en : null,
    name_so: typeof r?.name_so === "string" && r.name_so.trim() ? r.name_so : null,
    slug: typeof r?.slug === "string" && r.slug.trim() ? r.slug : null,
    icon: typeof r?.icon === "string" && r.icon.trim() ? r.icon : null,
    image_url: typeof r?.image_url === "string" && r.image_url.trim() ? r.image_url : null,
    parent_id: typeof r?.parent_id === "string" && r.parent_id ? r.parent_id : null,
    sort_order: Number.isFinite(sort) ? sort : null,
    is_active: typeof r?.is_active === "boolean" ? r.is_active : null,
  };
}

/**
 * The live `categories` rows, ordered by sort_order, active-only.
 *
 * Local-first like every other read here: a fresh cache answers instantly and
 * offline; a stale one is refreshed but NEVER replaced by a blank list when the
 * network fails; an unreadable table returns [] and the caller falls back to
 * the category texts the products actually carry. It never throws, and it is
 * never a "spinner forever" source — worst case is [] in a few hundred ms.
 */
export async function getCategories(force = false): Promise<Category[]> {
  const cached = await readCategoryCache();
  const fresh = cached !== null && Date.now() - cached.fetchedAt < CATEGORIES_TTL_MS;
  if (!force && fresh && cached) return cached.rows;

  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("categories")
        .select(CATEGORY_COLUMNS)
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("name_en", { ascending: true })
        .limit(100);
      if (!error && Array.isArray(data)) {
        const rows = (data as any[])
          .map(mapRowToCategory)
          .filter((c) => c.id && (c.name_en || c.name_so || c.slug));
        if (rows.length > 0) {
          await safeSet(CATEGORIES_KEY, JSON.stringify({ rows, fetchedAt: Date.now() }));
          return rows;
        }
        // The table answered with nothing active: same fallback vocabulary as
        // a failed read, not the old hardcoded chip list.
        if (cached) return cached.rows;
        return [];
      }
      if (error) logDbError("getCategories", error);
    }
  } catch (e) {
    logDbError("getCategories", e);
  }
  // Could not refresh: stale cache beats nothing.
  return cached ? cached.rows : [];
}

export async function getProductById(id: string): Promise<Product | null> {
  // Targeted read: fetching and parsing the whole 200-row catalog to find one
  // product was the hottest path in the app. Non-uuid ids (cart/web captures)
  // only exist locally, so they go straight to the cache.
  if (UUID_RE.test(id)) {
    try {
      if (await isBackendOnline()) {
        const { data, error } = await supabase
          .from("source_products")
          .select("*")
          .eq("id", id)
          .limit(1);
        if (!error && data && data.length > 0) {
          // Same category-name resolution the list paths get: a row wired only
          // through `category_id` would otherwise render a detail page with no
          // category pill while the very same product shows one in the grid.
          const [row] = await fillCategoryNamesFromCache([mapRowToProduct(data[0] as any)]);
          return withLivePrice(row);
        }
        if (error) {
          console.warn("[db]", "getProductById remote read, serving from cache:", error.message);
        }
      }
    } catch (e: any) {
      console.warn("[db]", "getProductById remote read, serving from cache:", e?.message);
    }
  }
  // Cache fallback: offline, or the row is not visible / not in the catalog.
  const all = await getProducts();
  return all.find((p) => p.id === id) || null;
}

/**
 * Row → app model.
 *
 * Two vocabularies meet here. `source_products` was created (202408010004) in
 * the marketplace's own terms — source_title, source_images, source_price,
 * in_stock — and both apps have always spoken a curated one — title_english,
 * images, price_cny_min, stock_status — which no migration added until
 * 202609250004. So a row can arrive with either set, and the curated one can be
 * NULL on rows the importer filled. Read every field from both names instead of
 * betting on which deploy this project is on: a product with a blank title and
 * no image is indistinguishable from "the catalog is empty" on this screen.
 */
function mapRowToProduct(p: any): Product {
  const curatedTitle = firstText(p.title_english, p.title, p.name);
  const originalTitle = firstText(p.title_original, p.source_title);
  const title = curatedTitle || originalTitle;

  const curatedPriceCny = positiveOr(firstNumber(p.price_cny_min, p.price_cny, p.source_price));
  const images =
    Array.isArray(p.images) && p.images.length > 0
      ? p.images
      : Array.isArray(p.source_images) && p.source_images.length > 0
        ? p.source_images
        : p.image
          ? [p.image]
          : [];

  return {
    id: p.id,
    marketplace: p.marketplace || "chinasuuq",
    // The table's marketplace-side key is the text column `source_id`;
    // `source_product_id` is what every other table in this schema calls it.
    source_product_id: firstText(p.source_product_id, p.source_id) || p.id,
    source_url: p.source_url || "",
    title_original: originalTitle || title,
    title_english: title,
    title_somali: firstText(p.title_somali) || title,
    description_original: firstText(p.description_original, p.source_description) || undefined,
    description_english: firstText(p.description_english, p.source_description) || undefined,
    description_somali: firstText(p.description_somali) || undefined,
    images,
    category: firstText(p.category) || "",
    // The FK exists in production but is ~0% populated (202610160002_category_
    // wiring.sql): it is read so a future sync makes `category_id` filtering
    // exact, while the text above stays the fallback matcher.
    category_id: typeof p.category_id === "string" && p.category_id ? p.category_id : null,
    // Staff metadata lives under `_`-prefixed keys of this jsonb. It is stripped
    // here so no screen rendering attributes as specs can leak `_curation`
    // notes; the placement itself is re-exposed on the typed `curation` field.
    attributes: sanitizeAttributes(p.attributes),
    curation: readCuration(p.attributes),
    variants: Array.isArray(p.variants) ? p.variants : [],
    moq: p.moq ?? 1,
    // MOQ provenance (migration 202609250003_moq_extraction). Kept as-is so
    // resolveMoq() can tell a human-confirmed minimum from a parser guess —
    // and so a bare `moq: 1` is never mistaken for "one piece is allowed".
    moq_source: normalizeMoqSource(p.moq_source),
    moq_confidence: normalizeMoqConfidence(p.moq_confidence),
    moq_raw_text: typeof p.moq_raw_text === "string" && p.moq_raw_text ? p.moq_raw_text : null,
    price_cny_min: curatedPriceCny ?? 0,
    price_cny_max: firstNumber(p.price_cny_max) ?? curatedPriceCny ?? 0,
    // The yuan figure is the fact; a row's `price_usd_estimated` only remembers
    // whatever rate was cached when the row was written. So derive USD from CNY at
    // the live rate and keep the stored number solely for CNY-less (USD-native)
    // rows — the same model src/store/cart.ts uses.
    price_usd_estimated:
      curatedPriceCny !== null
        ? curatedPriceCny / snapshotCnyPerUsd()
        : firstNumber(p.price_usd_estimated) ?? 0,
    domestic_shipping_cny: firstNumber(p.domestic_shipping_cny) ?? 0,
    // stock_status is the curated three-state flag; in_stock is the boolean the
    // importers write. 202609250004 keeps them in step by trigger, but a row
    // written before it can carry only one, so the boolean is the fallback
    // rather than a second opinion.
    stock_status: normalizeStockStatus(p.stock_status) ?? (p.in_stock === false ? "out_of_stock" : "in_stock"),
    supplier_rating: firstNumber(p.supplier_rating, p.seller_rating) ?? 0,
    sales_count: firstNumber(p.sales_count) ?? 0,
    last_synced_at: p.last_synced_at || p.updated_at || "",
    created_at: p.created_at || "",
  };
}

/** '' and NULL are the same absence here, and the DB allows both. */
function firstText(...values: unknown[]): string {
  for (const v of values) if (typeof v === "string" && v.trim()) return v;
  return "";
}

// =====================================================================
// INTERNAL ATTRIBUTES — the reserved `_` namespace
// =====================================================================
/**
 * The website's Mission Control stores staff metadata inside
 * `source_products.attributes` under keys prefixed with "_" (today:
 * `_curation` = {featured, rank, note, pinned_by, pinned_at}). That column is
 * documented as customer-facing product specs ("{ color: red }") and BOTH apps
 * render it to customers, so the strip must happen HERE — at hydration, before
 * a row is ever cached or handed to a screen. A screen that prints attributes
 * then physically cannot leak staff notes.
 */
export const INTERNAL_ATTRIBUTE_PREFIX = "_";
export const CURATION_ATTRIBUTE_KEY = "_curation";

/** Stripped copy of a raw attributes map, typed to the app's Record<string,string>. */
function sanitizeAttributes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.startsWith(INTERNAL_ATTRIBUTE_PREFIX)) continue;
    if (typeof v === "string") out[k] = v;
    else if (v !== null && v !== undefined) out[k] = String(v);
  }
  return out;
}

/**
 * The small curation reader the browse cards use for a "Featured" ribbon.
 * Tolerant of half-written values: anything unusable reads as "no placement",
 * never as a crash and never as featured-by-accident.
 */
export function readCuration(rawAttributes: unknown): ProductCuration {
  const none: ProductCuration = { featured: false, rank: null };
  let obj: Record<string, unknown> | null = null;
  if (rawAttributes && typeof rawAttributes === "object" && !Array.isArray(rawAttributes)) {
    obj = rawAttributes as Record<string, unknown>;
  } else if (typeof rawAttributes === "string" && rawAttributes.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawAttributes);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      return none;
    }
  }
  const node = obj?.[CURATION_ATTRIBUTE_KEY];
  if (!node || typeof node !== "object" || Array.isArray(node)) return none;
  const c = node as Record<string, unknown>;
  const rank = Number(c.rank);
  return {
    featured: c.featured === true,
    rank: Number.isFinite(rank) && rank >= 1 ? Math.round(rank) : null,
  };
}

function firstNumber(...values: unknown[]): number | null {
  for (const v of values) {
    const n = typeof v === "string" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Rate used when deriving USD from a row's yuan price: clamped into the plausible
 * CNY-per-USD band (2–20) so a stale or flipped snapshot rate can never make ¥1
 * read as $10,000 on a card. The FX store already guards this range; rows mapped
 * before it warms must not escape it.
 */
function snapshotCnyPerUsd(): number {
  return Math.min(Math.max(getCachedCnyPerUsdSync(), 2), 20);
}

/** A CHECK constraint keeps new rows honest; old rows and other generations do not. */
function normalizeStockStatus(v: unknown): Product["stock_status"] | null {
  return v === "in_stock" || v === "low_stock" || v === "out_of_stock" ? v : null;
}

/** The DB has a CHECK on this column; anything else is a stale cache row. */
function normalizeMoqSource(v: unknown): Product["moq_source"] {
  return v === "manual" || v === "regex" || v === "ai" ? v : null;
}

/** NUMERIC(4,3) can arrive as a string from some drivers. */
function normalizeMoqConfidence(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// =====================================================================
// MOQ PROVENANCE — writing the minimum back, local-first
// =====================================================================
import type { MoqSource } from "@/lib/moqIngest";
import { buildMoqCapture } from "@/lib/moqIngest";

export interface MoqDecision {
  moq: number;
  source: MoqSource;
  confidence: number;
  /** The marketplace wording this reading came from ("10件起批"). */
  rawText?: string | null;
}

/** record_moq_candidate() takes a uuid; a capture's `web-<id>` row has none. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Apply a decision to every cached copy of the product, offline-inclusive. */
async function applyMoqToLocalCache(productId: string, d: MoqDecision): Promise<void> {
  try {
    const all = await getProducts();
    const idx = all.findIndex((p) => p.id === productId);
    if (idx === -1) return;
    all[idx] = {
      ...all[idx],
      moq: d.moq,
      moq_source: d.source,
      moq_confidence: d.confidence,
      moq_raw_text: d.rawText ?? null,
    };
    await writeProductCache(all);
  } catch (e) { logDbError("applyMoqToLocalCache", e); }
}

/**
 * Persist "this is the minimum" for a product.
 *
 * Same local-first shape as every other write here: the local row is updated
 * first so the cart and the detail screen agree immediately, then the server is
 * asked. Who may ask is decided by RLS, not by this function:
 * `source_products` is writable only under `source_products_manage_admin`
 * (staff/super_admin), and record_moq_candidate() — the machine gate — is
 * granted to service_role only, so calling it from any app session is a
 * guaranteed permission error. A direct UPDATE is the path that actually works:
 * a staff session moves the catalog value, a customer's UPDATE matches zero
 * rows and the decision stays local, travelling with the cart snapshot instead.
 * The provenance columns arrive with migration 202609250003; before that the
 * UPDATE fails and the decision is local-only, which is the same visible
 * outcome as a non-staff caller.
 */
export async function saveMoqDecision(
  productId: string,
  d: MoqDecision
): Promise<{ local: boolean; remote: string | null }> {
  const decision: MoqDecision = {
    moq: Math.max(1, Math.floor(d.moq) || 1),
    source: d.source,
    confidence: Math.min(1, Math.max(0, d.confidence)),
    rawText: d.rawText ?? null,
  };
  await applyMoqToLocalCache(productId, decision);
  if (!UUID_RE.test(productId)) return { local: true, remote: null };
  try {
    if (await isBackendOnline()) {
      const patch: Record<string, unknown> = {
        moq: decision.moq,
        moq_source: decision.source,
        moq_confidence: decision.confidence,
        moq_raw_text: decision.rawText ? decision.rawText.slice(0, 500) : null,
      };
      if (decision.source === "manual") patch.moq_reviewed_at = new Date().toISOString();
      const { error, count } = await supabase
        .from("source_products")
        .update(patch, { count: "exact" })
        .eq("id", productId);
      if (error) return { local: true, remote: "error" };
      // Zero rows is RLS saying the caller is not staff, not a broken write.
      return { local: true, remote: (count ?? 0) > 0 ? "written" : null };
    }
  } catch (e) { logDbError("saveMoqDecision", e); }
  return { local: true, remote: null };
}

export interface AiMoqAnswer {
  moq: number;
  confidence: number;
  rawText: string | null;
}

/**
 * The paid fallback: when the offline parser cannot read the listing, ask the
 * product-enrich edge function (it authenticates the caller, quotes the page
 * text to the model, re-validates the answer, and persists it through
 * record_moq_candidate with source 'ai'). Best-effort: null on any failure —
 * the caller keeps showing the honest "unconfirmed" state.
 */
export async function enrichMoqWithAi(args: {
  productId?: string | null;
  title: string;
  marketplace?: string | null;
  capturedText: string | null | undefined;
}): Promise<AiMoqAnswer | null> {
  const productId = args.productId && UUID_RE.test(args.productId) ? args.productId : "";
  const body = {
    ...buildMoqCapture(productId, args.capturedText),
    title: args.title,
    marketplace: args.marketplace || "",
  };
  try {
    if (!(await isBackendOnline())) return null;
    const { data, error } = await supabase.functions.invoke("product-enrich", { body });
    if (error || !data || typeof data !== "object") return null;
    const res = data as { error?: string; moq?: unknown; moq_confidence?: unknown; moq_raw_text?: unknown; recorded?: unknown };
    if (res.error) return null;
    const moq = Number(res.moq);
    if (!Number.isInteger(moq) || moq < 1) return null;
    const answer: AiMoqAnswer = {
      moq,
      confidence: Number.isFinite(Number(res.moq_confidence)) ? Number(res.moq_confidence) : 0,
      rawText: typeof res.moq_raw_text === "string" ? res.moq_raw_text : null,
    };
    // The function already wrote it when it had a real row: mirror that truth.
    if (productId && res.recorded === "written") {
      await applyMoqToLocalCache(productId, {
        moq: answer.moq,
        source: "ai",
        confidence: answer.confidence,
        rawText: answer.rawText,
      });
    }
    return answer;
  } catch {
    return null;
  }
}


// =====================================================================
// MARKETPLACE PRODUCTS — curated catalog per marketplace
// =====================================================================

/**
 * Fetch in-stock products for a specific marketplace from Supabase.
 * Used as a fallback when the WebView is blocked (login wall / CDN block).
 *
 * The query filters ONLY on `marketplace`: it is the one column this screen
 * needs that every generation has (202408010014), and PostgREST fails a whole
 * statement over a single unknown column, so an earlier version that added
 * `.eq("stock_status")` and `.order("sales_count")` — columns no migration
 * created until 202609250004 — errored every time and this list silently
 * degenerated to whatever happened to be cached on the device. Stock and
 * popularity are applied below, where an absent column is just a default.
 */
export async function getMarketplaceProducts(
  marketplace: string
): Promise<Product[]> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("source_products")
        .select("*")
        .eq("marketplace", marketplace)
        .limit(60);
      if (!error && data && data.length) {
        return data
          .map((p: any) => mapRowToProduct(p))
          .filter((p) => p.stock_status !== "out_of_stock")
          .sort((a, b) => b.sales_count - a.sales_count || a.title_english.localeCompare(b.title_english))
          .slice(0, 30);
      }
    }
  } catch (e) { logDbError("getMarketplaceProducts", e); }
  // Fall back to local product cache filtered by marketplace
  const all = await getProducts();
  return all.filter((p) => p.marketplace === marketplace);
}

// =====================================================================
// SOURCING REQUESTS — the "captured marketplace products" feed the admin
// sourcing mission-control table
// =====================================================================
export interface SourcingCapture {
  id: string;
  customer_id?: string;
  marketplace: string;
  product_url: string;
  product_description: string;
  quantity: number;
  destination_city: string;
  price_cny?: number;
  price_usd?: number;
  images?: string[];
  selected_options?: Record<string, string>;
  status: string;
  created_at: string;
  synced: boolean;
}

const SOURCING_KEY = "chinasuuq-local-sourcing";

export async function getSourcingCaptures(): Promise<SourcingCapture[]> {
  const raw = await safeGet(SOURCING_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (e) { logDbError("getSourcingCaptures", e); }
  }
  return [];
}

export async function saveSourcingCapture(c: SourcingCapture): Promise<SourcingCapture> {
  const all = await getSourcingCaptures();
  all.unshift(c);
  await safeSet(SOURCING_KEY, JSON.stringify(all));

  // sync to Supabase `sourcing_requests` for the admin mission control
  try {
    if (await isBackendOnline()) {
      const { data: auth } = await supabase.auth.getUser();
      const row = adaptSourcing(c, auth?.user?.id ?? null);
      // Plain insert, not upsert. adaptSourcing deliberately omits `id`
      // (Postgres owns it), so `.upsert(..., {onConflict:"id"})` could never
      // match an existing row — it only forced PostgREST to require UPDATE,
      // which `anon` does not have, so a guest's capture was silently dropped.
      // The local capture id is the dedupe key on the device (setSourcingSynced
      // only flips after a successful write), so one insert per capture is right.
      const { error } = await supabase.from("sourcing_requests").insert(row);
      if (!error) {
        // mark synced
        await setSourcingSynced(c.id, true);
      }
    }
  } catch (e) { logDbError("saveSourcingCapture", e); }
  return c;
}

async function setSourcingSynced(id: string, synced: boolean): Promise<void> {
  const all = await getSourcingCaptures();
  const idx = all.findIndex((c) => c.id === id);
  if (idx === -1) return;
  all[idx] = { ...all[idx], synced };
  await safeSet(SOURCING_KEY, JSON.stringify(all));
}

// =====================================================================
// SHIPPING QUOTE — air/sea choice only; shipping paid on arrival (per product)
// =====================================================================
export const SHIPPING_METHODS = [
  { id: "air", label: "Air Freight", days: "5–12 days", desc: "Faster, paid on arrival" },
  { id: "sea", label: "Sea Freight", days: "25–40 days", desc: "Economical, paid on arrival" },
] as const;

// =====================================================================
// PROFILE — user profile + customer profile (syncs to admin mission control)
// =====================================================================
export interface UserProfile {
  id?: string;
  full_name: string;
  phone?: string | null;
  city?: string | null;
  business_name?: string | null;
  language?: string | null;
  is_active?: boolean;
  updated_at?: string;
}

export interface CustomerProfile {
  user_id: string;
  customer_type?: string | null;
  business_name?: string | null;
  city?: string | null;
  address_line1?: string | null;
  delivery_notes?: string | null;
  total_orders?: number;
  total_spent_usd?: number;
  tier?: string | null;
}

/**
 * User-scoped cache keys. These used to be bare device-wide constants, which
 * meant account B on a shared device read account A's cached profile and
 * addresses. They are now `${base}:${userId}`. The legacy un-namespaced value
 * is still read ONCE (and then removed) so existing installs keep their data.
 */
const PROFILE_KEY_BASE = "chinasuuq-local-profile";
const ADDRESSES_KEY_BASE = "chinasuuq-local-addresses";
const profileKey = (userId: string) => `${PROFILE_KEY_BASE}:${userId}`;
const addressesKey = (userId: string) => `${ADDRESSES_KEY_BASE}:${userId}`;

/** Read a namespaced user key, migrating once from the legacy bare key. */
async function readUserScopedKey(key: string, legacyKey: string): Promise<string | null> {
  const raw = await safeGet(key);
  if (raw !== null) return raw;
  const legacy = await safeGet(legacyKey);
  if (legacy !== null) {
    // Move, don't copy: after this the bare key is gone, so the next account
    // signing in on this device cannot read the previous one's data.
    await safeSet(key, legacy);
    await safeRemove(legacyKey);
  }
  return legacy;
}

/** Fetch the user's profile from Supabase `profiles`, falling back to cache. */
export async function getProfile(userId: string): Promise<UserProfile | null> {
  try {
    if (await isBackendOnline()) {
      // Independent tables, so one parallel round-trip instead of two serial
      // ones — this is on the profile screen's critical path.
      const [p, c] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        // city and business_name are not profiles columns — customer_profiles.
        supabase.from("customer_profiles").select("city, business_name").eq("user_id", userId).maybeSingle(),
      ]);
      const { data, error } = p;
      if (!error && data) {
        if (c.error) console.warn("[db]", "getProfile customer_profiles read:", c.error.message);
        const extra = c.error ? null : ((c.data as any) ?? null);
        const merged = {
          ...data,
          city: extra?.city ?? null,
          business_name: extra?.business_name ?? null,
        } as UserProfile;
        await safeSet(profileKey(userId), JSON.stringify(merged));
        return merged;
      }
    }
  } catch (e: any) {
    console.warn("[db]", "getProfile remote read — serving cache:", e?.message);
  }
  const cached = await readUserScopedKey(profileKey(userId), PROFILE_KEY_BASE);
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {
      // Corrupt cache → the profile screen opens blank and looks like the
      // server has nothing. Say so in the log.
      logDbError("readProfileCache:parse", e, { userId });
    }
  }
  return null;
}

/** Persist profile updates to Supabase `profiles` + `customer_profiles`.
 *
 *  `profiles` has no city column; the customer's city belongs to
 *  `customer_profiles`. Sending city to `profiles` would make Postgres reject
 *  the whole UPDATE (one unknown name fails the statement), so the payload is
 *  split across the two tables it actually belongs to.
 *
 *  Returns `{ error }` instead of throwing: call sites that ignore the result
 *  keep working, and ones that care can finally detect a failed write instead
 *  of being told everything was fine. The local optimistic cache is still
 *  written either way, so the app remains usable offline.
 */
export async function updateProfile(
  userId: string,
  updates: Partial<UserProfile>
): Promise<{ error: string | null }> {
  // `city` and `business_name` are customer_profiles columns, not profiles ones:
  // sending either to `profiles` fails the whole UPDATE on an unknown column.
  const { city, business_name, ...profileFields } = updates;
  const customerFields: Record<string, unknown> = {};
  if (city !== undefined) customerFields.city = city;
  if (business_name !== undefined) customerFields.business_name = business_name;

  let error: string | null = null;
  try {
    if (await isBackendOnline()) {
      if (Object.keys(profileFields).length > 0) {
        const { data: written, error: nameError } = await supabase
          .from("profiles")
          .update({ ...profileFields, updated_at: new Date().toISOString() })
          .eq("id", userId)
          .select("id");
        if (nameError) error = nameError.message;
        // Zero rows means the write was refused; the cache below must not then
        // render the new name as saved.
        else if (!written || written.length === 0) {
          error = "The server changed no rows — the profile was not saved.";
        }
      }
      if (Object.keys(customerFields).length > 0 && error === null) {
        // .select() on the upsert for the same reason as above: a denied upsert
        // that happens to hit an existing row answers 204 with zero rows and no
        // error, and the app would report a saved city that was never written.
        const { data: custRows, error: custError } = await supabase
          .from("customer_profiles")
          .upsert({ user_id: userId, ...customerFields, updated_at: new Date().toISOString() })
          .select("user_id");
        if (custError) error = custError.message;
        else if (!custRows || custRows.length === 0) {
          error = "The server changed no rows — the customer details were not saved.";
        }
      }
    }
  } catch (e: any) {
    console.warn("[db]", "updateProfile remote write:", e?.message);
    error = e?.message || "Could not save the profile.";
  }
  // Local cache. Offline (error === null, backend unreachable) keeps the change
  // for the next sync; a REFUSED online write does not, so the screen never
  // shows a name the database rejected.
  if (error === null) {
    try {
      const cur = await getProfile(userId) || { full_name: "" };
      await safeSet(profileKey(userId), JSON.stringify({ ...cur, ...updates }));
    } catch (e: any) {
      console.warn("[db]", "updateProfile cache write:", e?.message);
    }
  }
  return { error };
}

// =====================================================================
// ADDRESSES — saved delivery addresses (syncs to admin)
// =====================================================================
export interface SavedAddress {
  id?: string;
  user_id: string;
  label: string;
  full_name: string;
  phone: string;
  city: string;
  district?: string;
  address_line1: string;
  address_line2?: string;
  postal_code?: string;
  is_default?: boolean;
  created_at?: string;
  updated_at?: string;
}

/**
 * The address read has two possible answers and the screen has to be able to
 * tell them apart: "this customer has saved no address" and "we could not read
 * their addresses" used to render the same "No addresses yet".
 */
export interface AddressRead {
  addresses: SavedAddress[];
  /**
   * True only when neither Supabase nor a cached row on this device could
   * answer. Serving the cache is NOT a failure — that is the offline-first
   * design working — but a cache that has never been filled says nothing about
   * what the account actually holds.
   */
  failed: boolean;
}

export async function readAddresses(userId: string): Promise<AddressRead> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase.from("addresses").select("*").eq("user_id", userId).order("is_default", { ascending: false });
      if (!error && data) {
        const mapped = data.map((r: any) => unadaptAddress(r));
        await safeSet(addressesKey(userId), JSON.stringify(mapped));
        return { addresses: mapped as SavedAddress[], failed: false };
      }
      // A rejected SELECT (RLS, schema) is a failed read, not an empty book.
      if (error) logDbError("readAddresses", error, { userId });
    }
  } catch (e: any) {
    console.warn("[db]", "readAddresses remote read — serving cache:", e?.message);
  }
  const cached = await readUserScopedKey(addressesKey(userId), ADDRESSES_KEY_BASE);
  if (cached) {
    try { return { addresses: JSON.parse(cached) as SavedAddress[], failed: false }; } catch (e) {
      logDbError("readAddressesCache:parse", e, { userId });
    }
  }
  return { addresses: [], failed: true };
}

/** Rows only, for callers that cannot act on a failed read. A screen that has
 *  to distinguish empty from broken wants readAddresses() instead. */
export async function getAddresses(userId: string): Promise<SavedAddress[]> {
  return (await readAddresses(userId)).addresses;
}

/** Offline-only message for the two address writes: they have no pending-sync
 *  queue (unlike orders), so a device-local row is silently overwritten by the
 *  next online read — the customer has to hear that now, not later. */
const ADDRESS_OFFLINE_SAVED =
  "You're offline — this address was kept on this device only and won't reach your account until you're back online.";
const ADDRESS_OFFLINE_DELETE =
  "You're offline — this address is hidden on this device but will come back, because the delete never reached your account.";

/**
 * Save or update an address.
 *
 * The device copy is still written first — same local-first behaviour, so the
 * list updates instantly and an offline save is not lost — but the result now
 * says whether the row reached production. Before this the sync error only
 * reached console.warn and the write returned nothing, which is how every
 * failed address save was reported to the customer as "Saved".
 */
export async function saveAddress(
  addr: SavedAddress
): Promise<{ ok: boolean; error?: string }> {
  // Local first
  const all = await getAddresses(addr.user_id);
  let result: SavedAddress;
  if (addr.id) {
    const idx = all.findIndex((a) => a.id === addr.id);
    if (idx >= 0) all[idx] = { ...all[idx], ...addr, updated_at: new Date().toISOString() };
    result = all[idx];
  } else {
    result = { ...addr, id: `addr-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    all.unshift(result);
  }
  await safeSet(addressesKey(addr.user_id), JSON.stringify(all));
  // Sync to Supabase (the row is `addresses`, owned by user_id)
  try {
    if (!(await isBackendOnline())) return { ok: false, error: ADDRESS_OFFLINE_SAVED };
    const row = adaptAddress(addr, addr.user_id);
    let syncError: string | null = null;
    // If the user just set this address as default, clear others. A refusal
    // here leaves two defaults, so it is kept as the reported error unless the
    // write below fails for a worse reason.
    if (addr.is_default) {
      const { error: clearError } = await supabase
        .from("addresses")
        .update({ is_default: false })
        .eq("user_id", addr.user_id)
        .neq("id", result.id || "00000000-0000-0000-0000-000000000000");
      if (clearError) syncError = clearError.message;
    }
    // A device-generated id (`addr-…`) is not a uuid: it can only be an
    // insert, and the server's uuid is then adopted back by the next read.
    const isUuid = UUID_RE.test(result.id || "");
    const { error } = isUuid
      ? await supabase.from("addresses").update(row).eq("id", result.id).select().single()
      : await supabase.from("addresses").insert(row).select().single();
    if (error) syncError = error.message;
    if (syncError) return { ok: false, error: syncError };
    return { ok: true };
  } catch (e: any) {
    console.warn("[db]", "saveAddress remote sync:", e?.message);
    return { ok: false, error: e?.message || "Could not sync the address." };
  }
}

/**
 * Delete an address.
 *
 * Mirrors deleteSavedPaymentMethod(): the local row is dropped either way, and
 * the caller is told when the server row survived. Swallowing that error (the
 * old console.warn) is what made a deleted address REAPPEAR on the next good
 * read while the screen had reported it gone.
 */
export async function deleteAddress(
  id: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  const dropLocal = async () => {
    const all = await getAddresses(userId);
    await safeSet(addressesKey(userId), JSON.stringify(all.filter((a) => a.id !== id)));
  };
  // A device-generated `addr-…` row has nothing to delete remotely: it is gone
  // for good, so this is a success and not a failure to report.
  if (!UUID_RE.test(id)) {
    await dropLocal();
    return { ok: true };
  }
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("addresses")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) return { ok: false, error: error.message };
      // Zero rows back = the delete was refused. The local copy is kept, because
      // dropping it would make the row vanish on this device and reappear on the
      // next good read while the screen had already reported it gone.
      if (!data || data.length === 0) {
        return { ok: false, error: "The server deleted no rows — the address was not removed." };
      }
      await dropLocal();
      return { ok: true };
    }
  } catch (e: any) {
    console.warn("[db]", "deleteAddress remote sync:", e?.message);
    return { ok: false, error: e?.message || "Could not delete the address." };
  }
  return { ok: false, error: ADDRESS_OFFLINE_DELETE };
}

// =====================================================================
// PAYMENTS — order payment records (read-mostly, links to admin)
// =====================================================================
export interface PaymentRecord {
  id: string;
  order_id?: string;
  amount: number;
  currency?: string;
  method?: string;
  status?: string;
  reference?: string;
  shipping_method?: string;
  created_at?: string;
}
export async function getPaymentsByUser(userId: string): Promise<PaymentRecord[]> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("orders")
        .select("id, reference, total_usd, payment_status, shipping_method, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        // Bounded on purpose. This paid the whole `orders` table for a customer
        // into one array on the payment-methods screen, so the screen got
        // strictly slower with every order ever placed — the same cap the order
        // list already uses (getOrdersByUser), newest-first so what is cut is
        // the oldest history.
        .limit(ORDER_QUERY_CAP);
      if (!error && data) {
        return data.map((o: any) => ({
          id: o.id,
          reference: o.reference,
          amount: o.total_usd ?? 0,
          status: o.payment_status ?? "pending",
          shipping_method: o.shipping_method,
          created_at: o.created_at,
        }));
      }
    }
  } catch (e) { logDbError("getPaymentsByUser", e); }
  return [];
}

// =====================================================================
// FAVORITES / WISHLIST
// =====================================================================
export async function getFavorites(userId: string): Promise<Product[]> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("favorites")
        .select("*, source_products(*)")
        .eq("user_id", userId)
        // The embed is a FULL product row per favorite (titles, descriptions,
        // images, variants, attributes), and this read had no cap at all: the
        // wishlist screen's payload grew with every heart the customer tapped,
        // over the wire and through JSON.parse on the JS thread.
        // No `.order()` here on purpose — `favorites` is written as
        // {user_id, product_id} only (lib/supabase-adapter.ts adaptFavorite) and
        // the base table was never committed, so ordering by a column that may
        // not exist would fail the whole read and show an empty wishlist.
        .limit(FAVORITES_QUERY_CAP);
      if (!error && data) {
        // Per-row guard: one favorite pointing at a deleted product (an
        // orphan row whose source_products embed is null) used to throw in
        // mapRowToProduct and take the whole wishlist down with it.
        const rows: Product[] = [];
        for (const f of data as any[]) {
          try {
            rows.push(mapRowToProduct(f.source_products));
          } catch {
            /* orphan favorite — drop this row, keep the rest */
          }
        }
        return rows;
      }
    }
  } catch (e: any) {
    console.warn("[db]", "getFavorites:", e?.message);
  }
  return [];
}

/**
 * How many items the customer has saved — as a count, not as rows.
 *
 * The account tab needed one number and was receiving up to FAVORITES_QUERY_CAP
 * favourite rows, each carrying a FULL `source_products` embed, only to call
 * `.length` on them in JS. That was the heaviest read on a screen customers open
 * on the way to something else. `head: true` asks PostgREST for the count alone:
 * no row payload, no JSON.parse on the JS thread.
 *
 * `null` means "could not read it" and is deliberately not folded into `0`, so
 * the badge can't claim a customer has no saved items because of a network blip.
 */
export async function getFavoritesCount(userId: string): Promise<number | null> {
  try {
    if (await isBackendOnline()) {
      const { count, error } = await supabase
        .from("favorites")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      if (!error) return count ?? 0;
      console.warn("[db]", "getFavoritesCount:", error.message);
    }
  } catch (e) {
    logDbError("getFavoritesCount", e, { userId });
  }
  return null;
}

/**
 * Is this one product saved? Replaces the product screen's habit of loading the
 * entire wishlist (with every product row) to answer a yes/no question, which it
 * did on every product open. Same lookup shape `toggleFavorite` already uses.
 */
export async function isFavorite(userId: string, productId: string): Promise<boolean> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("favorites")
        .select("id")
        .eq("user_id", userId)
        .eq("product_id", productId)
        .maybeSingle();
      if (!error) return !!data;
      console.warn("[db]", "isFavorite:", error.message);
    }
  } catch (e) {
    logDbError("isFavorite", e, { userId, productId });
  }
  return false;
}

/**
 * Flip one product's saved state.
 *
 * Returns BOTH facts, because they differ: `saved` is the state to render and
 * `ok` says whether the server actually accepted the change. A refused delete
 * and a refused insert both leave `saved` at the previous value with
 * `ok: false`, so a heart never fills (or empties) on a write the database
 * rejected — the old boolean return made "still saved" and "the write failed"
 * indistinguishable to callers.
 */
export async function toggleFavorite(
  userId: string,
  productId: string
): Promise<{ ok: boolean; saved: boolean; error?: string }> {
  try {
    if (await isBackendOnline()) {
      const { data, error: findError } = await supabase
        .from("favorites")
        .select("id")
        .eq("user_id", userId)
        .eq("product_id", productId)
        .maybeSingle();
      if (findError) {
        console.warn("[db]", "toggleFavorite lookup:", findError.message);
        return { ok: false, saved: false, error: findError.message };
      }
      if (data) {
        const { data: removed, error: deleteError } = await supabase
          .from("favorites")
          .delete()
          .eq("id", data.id)
          .select("id");
        if (deleteError) {
          console.warn("[db]", "toggleFavorite delete:", deleteError.message);
          return { ok: false, saved: true, error: deleteError.message };
        }
        // Zero rows back = the delete was refused. The row is still there.
        if (!removed || removed.length === 0) {
          console.warn("[db]", "toggleFavorite delete: server removed no rows");
          return { ok: false, saved: true, error: "The server deleted no rows." };
        }
        return { ok: true, saved: false };
      }
      const row = adaptFavorite(userId, productId);
      const { data: inserted, error: insertError } = await supabase
        .from("favorites")
        .insert(row)
        .select("id");
      if (insertError) {
        // An unverified insert must not report "favorited": the caller's heart
        // would fill while the row stayed empty.
        console.warn("[db]", "toggleFavorite insert:", insertError.message);
        return { ok: false, saved: false, error: insertError.message };
      }
      if (!inserted || inserted.length === 0) {
        return { ok: false, saved: false, error: "The server stored no row." };
      }
      return { ok: true, saved: true };
    }
  } catch (e: any) {
    console.warn("[db]", "toggleFavorite:", e?.message);
    return { ok: false, saved: false, error: e?.message || "Could not update favourites." };
  }
  return { ok: false, saved: false, error: "Backend unreachable." };
}

// =====================================================================
// SUPPORT TICKETS — `support_tickets` (user_id, subject, category) plus one
// `support_messages` row carrying the body. There is no description column.
// =====================================================================
export interface SupportTicketInput {
  subject: string;
  message: string; // stored as a support_messages row
  category?: string; // defaults to 'other'
}

export interface SupportTicketResult {
  ok: boolean;
  id?: string;
  ticketNumber?: string;
  error?: string;
}

/** Create a support ticket in Supabase. Requires a logged-in user. */
export async function createSupportTicket(
  input: SupportTicketInput,
  profileId: string | null
): Promise<SupportTicketResult> {
  if (!profileId) {
    return { ok: false, error: "Please sign in to submit a support ticket." };
  }
  const subject = (input.subject || "").trim();
  const message = (input.message || "").trim();
  if (!subject || !message) {
    return { ok: false, error: "Subject and message are required." };
  }
  try {
    if (await isBackendOnline()) {
      // Production's vocabulary: `user_id` (not profile_id), no `description`
      // and no `ticket_number` on support_tickets — the body is a row in
      // support_messages and the display reference comes from the id.
      const { data, error } = await supabase
        .from("support_tickets")
        .insert({
          user_id: profileId,
          subject,
          category: input.category || "other",
        })
        .select("id, created_at")
        .maybeSingle();
      if (error) {
        return { ok: false, error: error.message };
      }
      if (!data?.id) {
        return { ok: false, error: "The ticket was not stored." };
      }
      const messageError = await supabase
        .from("support_messages")
        .insert({ ticket_id: data.id, sender_id: profileId, message });
      if (messageError.error) {
        // The ticket exists but the customer's words did not land; say so
        // rather than reporting a ticket nobody can read.
        return { ok: false, error: messageError.error.message };
      }
      return {
        ok: true,
        id: data.id,
        ticketNumber: `CS-${String(data.id).slice(0, 8).toUpperCase()}`,
      };
    }
    return { ok: false, error: "Backend is offline. Please try again later." };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not submit ticket." };
  }
}

// =====================================================================
// NOTIFICATIONS — unread count badge
// =====================================================================
/** Count unread notifications (`read = false`) for a user. */
export async function getUnreadNotificationCount(userId: string, mutedTypes: string[] = []): Promise<number> {
  try {
    if (await isBackendOnline()) {
      let query = supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("read", false)
        .eq("user_id", userId);
      if (mutedTypes.length) query = query.not("type", "in", "(" + mutedTypes.join(",") + ")");
      const { count, error } = await query;
      if (!error && typeof count === "number") return count;
    }
  } catch (e) { logDbError("getUnreadNotificationCount", e); }
  const cached = await readNotificationCache();
  return (cached[userId] ?? []).filter((row) => !row.read && !mutedTypes.includes(row.type)).length;
}

// =====================================================================
// NOTIFICATIONS — screen-facing reads/writes (offline-first)
// =====================================================================
export interface AppNotification {
  id: string;
  title: string;
  body: string | null;
  type: string;
  read: boolean;
  created_at: string;
}

const NOTIFICATIONS_CACHE_KEY = "chinasuuq-notifications-cache";

async function readNotificationCache(): Promise<Record<string, AppNotification[]>> {
  const raw = await safeGet(NOTIFICATIONS_CACHE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (e) { logDbError("readNotificationCache", e); }
  }
  return {};
}

/**
 * Newest notifications for a user. Supabase first; on any failure the last
 * server response cached on the device is served instead of an empty list.
 */
export async function getNotifications(
  userId: string,
  limit = 50
): Promise<AppNotification[]> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, title, body, type, read, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (!error && data) {
        const rows = data as AppNotification[];
        const cache = await readNotificationCache();
        cache[userId] = rows;
        await safeSet(NOTIFICATIONS_CACHE_KEY, JSON.stringify(cache));
        return rows;
      }
    }
  } catch (e) { logDbError("getNotifications", e); }
  const cache = await readNotificationCache();
  const cached = cache[userId];
  if (!cached?.length) throw new Error("Could not load the inbox.");
  return cached.slice(0, limit);
}

/** The inbox and the badge stay unread until the server confirms the write. */
export async function markAllNotificationsRead(
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (await isBackendOnline()) {
      // Count first: an UPDATE that changes 0 rows is ALSO the correct answer
      // when nothing is unread, so zero rows alone cannot tell "already read"
      // from "RLS refused". A non-zero unread count plus zero rows changed is
      // unambiguously a refused write.
      const { count: unread, error: countError } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("read", false);
      if (countError) return { ok: false, error: countError.message };
      const { data: changed, error } = await supabase
        .from("notifications")
        .update({ read: true })
        .eq("user_id", userId)
        .eq("read", false)
        .select("id");
      if (error) return { ok: false, error: error.message };
      if ((unread ?? 0) > 0 && (!changed || changed.length === 0)) {
        return { ok: false, error: "The server changed no rows — notifications were not marked read." };
      }
      const cache = await readNotificationCache();
      if (cache[userId]) {
        cache[userId] = cache[userId].map((n) => ({ ...n, read: true }));
        await safeSet(NOTIFICATIONS_CACHE_KEY, JSON.stringify(cache));
      }
      return { ok: true };
    }
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not mark notifications read." };
  }
  return { ok: false, error: "Unable to connect. Please try again." };
}

// =====================================================================
// SAVED PAYMENT METHODS — customer_payment_methods (offline-first)
// =====================================================================
export interface SavedPaymentMethod {
  id: string;
  method: string;
  identifier: string;
  label: string | null;
  is_default: boolean;
}

const PAYMENT_METHODS_CACHE_KEY = "chinasuuq-payment-methods-cache";

async function readPaymentMethodsCache(): Promise<Record<string, SavedPaymentMethod[]>> {
  const raw = await safeGet(PAYMENT_METHODS_CACHE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch (e) { logDbError("readPaymentMethodsCache", e); }
  }
  return {};
}

async function writePaymentMethodsCache(
  cache: Record<string, SavedPaymentMethod[]>
): Promise<void> {
  await safeSet(PAYMENT_METHODS_CACHE_KEY, JSON.stringify(cache));
}

/** Saved payment methods for a profile, defaults first. */
export async function getSavedPaymentMethods(
  profileId: string
): Promise<SavedPaymentMethod[]> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("customer_payment_methods")
        .select("id, method, identifier, label, is_default")
        .eq("profile_id", profileId)
        .order("is_default", { ascending: false });
      if (!error && data) {
        const rows = data as SavedPaymentMethod[];
        const cache = await readPaymentMethodsCache();
        cache[profileId] = rows;
        await writePaymentMethodsCache(cache);
        return rows;
      }
    }
  } catch (e) { logDbError("getSavedPaymentMethods", e); }
  const cache = await readPaymentMethodsCache();
  return cache[profileId] || [];
}

/** Add a saved method; offline it is kept locally (id prefixed `local-`)
 *  so checkout still sees the customer's choice until the backend returns. */
export async function addSavedPaymentMethod(input: {
  profileId: string;
  method: string;
  identifier: string;
  label: string | null;
  isDefault: boolean;
}): Promise<{ row?: SavedPaymentMethod; error?: string }> {
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("customer_payment_methods")
        .insert({
          profile_id: input.profileId,
          method: input.method,
          identifier: input.identifier,
          label: input.label,
          is_default: input.isDefault,
        })
        .select("id, method, identifier, label, is_default")
        .single();
      if (error) return { error: error.message };
      const row = data as SavedPaymentMethod;
      const cache = await readPaymentMethodsCache();
      cache[input.profileId] = [row, ...(cache[input.profileId] || [])];
      await writePaymentMethodsCache(cache);
      return { row };
    }
  } catch (e: any) {
    return { error: e?.message || "Could not save payment method." };
  }
  const row: SavedPaymentMethod = {
    id: `local-${Date.now()}`,
    method: input.method,
    identifier: input.identifier,
    label: input.label,
    is_default: input.isDefault,
  };
  const cache = await readPaymentMethodsCache();
  cache[input.profileId] = [row, ...(cache[input.profileId] || [])];
  await writePaymentMethodsCache(cache);
  return { row };
}

/** Delete a saved method; local-only rows are simply dropped from the cache. */
export async function deleteSavedPaymentMethod(
  profileId: string,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  const dropLocal = async () => {
    const cache = await readPaymentMethodsCache();
    cache[profileId] = (cache[profileId] || []).filter((m) => m.id !== id);
    await writePaymentMethodsCache(cache);
  };
  if (id.startsWith("local-")) {
    await dropLocal();
    return { ok: true };
  }
  try {
    if (await isBackendOnline()) {
      const { data, error } = await supabase
        .from("customer_payment_methods")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) return { ok: false, error: error.message };
      // Zero rows = refused. Keep the local row: dropping it would show the
      // method gone until the next read brought it back.
      if (!data || data.length === 0) {
        return { ok: false, error: "The server deleted no rows — the payment method was not removed." };
      }
    }
  } catch (e: any) {
    return { ok: false, error: e?.message || "Could not remove payment method." };
  }
  await dropLocal();
  return { ok: true };
}

// =====================================================================
// SIGN-OUT — purge everything that belongs to a PERSON, not the device
// =====================================================================
/**
 * Remove every user-scoped AsyncStorage cache on signOut: queued/synced
 * orders, profile + addresses (namespaced AND the legacy bare keys),
 * notifications, payment methods. Favorites are server-only (no local
 * cache exists here), so nothing to purge for them.
 *
 * Deliberately NOT touched: the product cache, marketplace translate cache
 * and fx rate — those are device-wide, non-personal data.
 */
export async function purgeUserScopedCaches(): Promise<void> {
  try {
    await ordersWrite;
    const keys = await AsyncStorage.getAllKeys();
    const personal = keys.filter(
      (k) =>
        k === ORDERS_KEY || k.startsWith(`${ORDERS_KEY}:`) ||
        k === NOTIFICATIONS_CACHE_KEY ||
        k === PAYMENT_METHODS_CACHE_KEY ||
        k === SOURCING_KEY ||
        k === PROFILE_KEY_BASE ||
        k === ADDRESSES_KEY_BASE ||
        k.startsWith(`${PROFILE_KEY_BASE}:`) ||
        k.startsWith(`${ADDRESSES_KEY_BASE}:`)
    );
    if (personal.length > 0) await AsyncStorage.multiRemove(personal);
  } catch (e: any) {
    console.warn("[db]", "purgeUserScopedCaches:", e?.message);
  }
}
