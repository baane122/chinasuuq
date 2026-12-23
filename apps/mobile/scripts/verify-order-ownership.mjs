// Run the real repository against a phone shared by two simulated accounts.
// Only the storage, session, transport, clock timers and FX boundary are stubbed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync("src/db/index.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
});
let owner = "a";
let offline = true;
let diskFull = false;
const storage = new Map([["chinasuuq-local-orders", JSON.stringify([{ id: "unowned", synced: false }])]]);
const writes = [];
const phone = {
  getItem: async (key) => storage.get(key) ?? null,
  setItem: async (key, value) => {
    if (diskFull) throw new Error("Device storage full");
    storage.set(key, value);
  },
  getAllKeys: async () => [...storage.keys()],
  multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
};
const supabase = {
  auth: {
    getSession: async () => ({ data: { session: owner ? { user: { id: owner }, access_token: "test-" + owner } : null } }),
  },
  rpc: (name, params) => ({
    setHeader: async (key, value) => {
      assert.equal(name, "submit_mobile_order");
      assert.equal(key, "Authorization");
      writes.push([value, params.p_reference]);
      return { data: { id: "server-" + params.p_reference, total_usd: "19.30" }, error: null };
    },
  }),
};
const modules = {
  "@react-native-async-storage/async-storage": phone,
  "@/lib/supabase": { supabase, SUPABASE_URL: "https://example.invalid", withDeadline: async (p) => p },
  "@/lib/exchange": { subscribeFx() {} },
  "@/lib/supabase-adapter": {},
  "@/lib/in-batches": {},
  "@/lib/moqIngest": {},
  "@/lib/basketPricing": await import("../src/lib/basketPricing.ts"),
};
const db = {};
const fetchMock = async () => { if (offline) throw new Error("Network request failed"); };
new Function("exports", "require", "fetch", "setTimeout", "console", outputText)(
  db, (id) => { assert.ok(id in modules, id); return modules[id]; }, fetchMock, () => 0, { warn() {} }
);
storage.set("chinasuuq-notifications-cache", JSON.stringify({
  a: [{ type: "shipment", read: false }, { type: "promotion", read: false }, { type: "payment", read: true }],
}));
assert.equal(await db.getUnreadNotificationCount("a", ["promotion"]), 1);
assert.equal(await db.getUnreadNotificationCount("b"), 0);
assert.equal((await db.getNotifications("a")).length, 3);
await assert.rejects(db.getNotifications("b"), /Could not load/, "offline without a cache is not an empty inbox");
assert.equal((await db.markAllNotificationsRead("a")).ok, false);
assert.equal(await db.getUnreadNotificationCount("a"), 2, "a failed write must not erase offline unread indicators");
console.log("  ok   offline notification badges stay private and reflect confirmed read status");

const draft = { reference: "first", items: [{ quantity: 1 }], total_usd: 11, shipping_method: "air" };

assert.deepEqual(await db.getOrders(), [], "unowned records must stay private");
const cancelled = await db.createOrder({ ...draft, reference: "discard" }, "a");
assert.equal((await db.updateOrderStatus(cancelled.id, "cancelled")).ok, true);
assert.equal(await db.syncPendingOrders("a"), 0, "do not send a cancelled offline order");
assert.equal(writes.length, 0);
const cacheKey = "chinasuuq-local-orders:a";
const remote = { ...draft, status: "pending", synced: true, id: "01234567-89ab-4321-9000-1234567890ab" };
storage.set(cacheKey, JSON.stringify([remote]));
assert.equal((await db.updateOrderStatus(remote.id, "cancelled")).ok, false, "remote orders need a server receipt");
assert.equal((await db.getOrders())[0].status, "pending");
storage.delete(cacheKey);
console.log("  ok   cancelled drafts stay off the network and offline server cancellations stay unconfirmed");
const queued = await db.createOrder(draft, "a");
assert.equal(queued.ok, true);
assert.equal(queued.stored, false);
assert.equal((await db.getOrders()).length, 1);
owner = "b";
assert.deepEqual(await db.getOrders(), []);
assert.equal(await db.getOrderById(queued.id), null);
assert.equal((await db.createOrder(draft, "a")).ok, false, "an expired checkout cannot move to another account");
assert.equal(await db.syncPendingOrders("a"), 0);
assert.equal(await db.syncPendingOrders("b"), 0);
assert.equal(writes.length, 0);
owner = null;
assert.deepEqual(await db.getOrders(), []);
assert.equal((await db.createOrder(draft, "a")).ok, false);
console.log("  ok   guests, legacy records, switched sessions and queued orders are isolated");

owner = "a";
diskFull = true;
assert.equal((await db.createOrder({ ...draft, reference: "second" }, "a")).ok, false);
assert.equal((await db.getOrders()).length, 1);
diskFull = false;
offline = false;
await db.refreshBackendState();
const first = db.syncPendingOrders("a");
assert.equal(first, db.syncPendingOrders("a"));
assert.equal(await first, 1);
assert.equal(await db.syncPendingOrders("a"), 0);
assert.deepEqual(writes, [["Bearer test-a", "first"]]);
const [row] = await db.getOrders();
assert.equal(row.id, "server-first");
assert.equal(row.total_usd, 19.3);
assert.equal(row.synced, true);
console.log("  ok   storage failures preserve existing orders and concurrent sync sends once");

diskFull = true;
const placed = await db.createOrder({ ...draft, reference: "third" }, "a");
assert.equal(placed.stored, true, "a confirmed payment must not prompt another submission");
assert.equal(placed.id, "server-third");
await db.purgeUserScopedCaches();
assert.equal(storage.size, 0);
assert.doesNotMatch(readFileSync("app/orders/success.tsx", "utf8"), /clearCart\s*\(/);
console.log("  ok   a confirmed order survives cache failure, sign-out purges local records and receipts never clear the cart");
