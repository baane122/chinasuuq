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
const accepted = new Map();
const definiteMinimum = new Set();
const uncertain = new Set();
const failedLookup = new Set();
const lookups = [];
const minimumError = {code:"22023",message:"ChinaSuuq: minimum merchandise cart is $150 USD, excluding fees and shipping"};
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
  from: (name) => {
    assert.equal(name,"orders");
    const filters={};
    const chain={
      select:()=>chain, eq:(k,v)=>{filters[k]=v;return chain;},limit:()=>chain,
      setHeader:async (k,v)=>{
        assert.equal(k,"Authorization"); assert.equal(v,"Bearer test-"+owner);
        assert.equal(filters.user_id,owner);lookups.push(filters.reference);
        return failedLookup.has(filters.reference) ? {data:null,error:{message:"timeout"}}
          : {data:accepted.has(filters.reference)?[accepted.get(filters.reference)]:[],error:null};
      },
    };
    return chain;
  },
  rpc: (name, params) => ({
    setHeader: async (key, value) => {
      if (["first","stale","third"].includes(params.p_reference)) {
        assert.equal(name, "submit_mobile_order_v2");
        assert.equal(params.p_expected_goods_cents,27545);
        assert.equal(params.p_expected_fee_cents,2204);
        assert.equal(params.p_expected_total_cents,29749);
        assert.equal(params.p_service_fee_pct, undefined);
        if (params.p_reference==="stale") return {data:null,error:{code:"22023",message:"ChinaSuuq: basket price changed, review before submitting"}};
      } else assert.equal(name, "submit_mobile_order");
      assert.equal(key, "Authorization");
      writes.push([value, params.p_reference]);
      if(definiteMinimum.has(params.p_reference)) return {data:null,error:minimumError};
      if(uncertain.has(params.p_reference)) throw new Error("Transport timeout");
      return { data: { id: "server-" + params.p_reference, total_usd: "297.49", subtotal_usd: "275.45", service_fee_usd: "22.04" }, error: null };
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

const draft = { pricing_version:2, reference: "first", items: [{ quantity: 1, price_usd:275.45, product_name:"Goods" }], subtotal_usd:275.45,service_fee_usd:22.04,total_usd:297.49, shipping_method:"air" };
assert.equal((await db.createOrder({...draft,pricing_version:undefined}, "a")).ok,false);
assert.equal((await db.createOrder({...draft,service_fee_usd:13.77}, "a")).ok,false);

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
assert.equal(row.total_usd, 297.49);
assert.equal(row.service_fee_usd,22.04);
assert.equal(row.synced, true);
console.log("  ok   storage failures preserve existing orders and concurrent sync sends once");

storage.set(cacheKey,JSON.stringify([{...draft,reference:"stale",id:"local-stale",synced:false,status:"pending"}]));
assert.equal(await db.syncPendingOrders("a"),0);
assert.equal((await db.getOrders())[0].sync_issue,"price_changed");
assert.equal(await db.syncPendingOrders("a"),0);
assert(!lookups.includes("stale"),"tiered prices are never replayed through the legacy endpoint");
// Reconnected old drafts: definite minimum rejects stop; unknown transport or
// unknown read stays retryable; an accepted reference keeps ORIGINAL money.
const mkDraft=(id,reference,price)=>({pricing_version:undefined,shipping_method:"air",id,reference,status:"pending",synced:false,items:[{id:"item",product_name:"Saved goods",quantity:1,price_usd:price}],total_usd:price});
const queuedRows=[mkDraft("local-min","minimum",149.99),mkDraft("local-fx","fxchanged",150),mkDraft("local-unknown","uncertain",200),mkDraft("local-old","accepted",91),mkDraft("local-look","lookupfailed",170)];
definiteMinimum.add("minimum"); definiteMinimum.add("fxchanged");
uncertain.add("uncertain");failedLookup.add("lookupfailed");
accepted.set("accepted",{id:"server-original",reference:"accepted",status:"confirmed",payment_status:"confirmed",subtotal_usd:"91.00",service_fee_usd:"4.55",total_usd:"95.55"});
storage.set(cacheKey,JSON.stringify(queuedRows));
assert.equal(await db.syncPendingOrders("a"),1);
let saved=await db.getOrders();
assert.equal(saved.find(o=>o.reference==="minimum").sync_issue,"minimum_cart");
assert.equal(saved.find(o=>o.reference==="minimum").items[0].price_usd,149.99);
assert.equal(saved.find(o=>o.reference==="fxchanged").sync_issue,"minimum_cart");
assert.equal(saved.find(o=>o.reference==="uncertain").sync_issue,undefined);
assert.equal(saved.find(o=>o.reference==="lookupfailed").sync_issue,undefined);
assert.equal(saved.find(o=>o.reference==="accepted").id,"server-original");
assert.equal(saved.find(o=>o.reference==="accepted").total_usd,95.55);
assert.equal(saved.find(o=>o.reference==="accepted").subtotal_usd,91);
assert.equal(saved.find(o=>o.reference==="accepted").payment_status,"confirmed");
assert.equal(saved.find(o=>o.reference==="accepted").local_id,"local-old");
assert.equal(writes.some(([,ref])=>ref==="accepted"||ref==="lookupfailed"),false);
const before=writes.length;
assert.equal(await db.syncPendingOrders("a"),0);
assert.deepEqual(writes.slice(before),[["Bearer test-a","uncertain"]]);
uncertain.delete("uncertain");failedLookup.delete("lookupfailed");
assert.equal(await db.syncPendingOrders("a"),2);
saved=await db.getOrders();
assert.equal(saved.find(o=>o.reference==="minimum").sync_issue,"minimum_cart");
assert.equal(saved.find(o=>o.reference==="uncertain").synced,true);
const progress = await import("../src/lib/orderProgress.ts");
const blocked = saved.find(o=>o.reference==="minimum");
assert.equal(progress.orderLabel(blocked,false),"Review cart");
assert.equal(progress.orderLabel(blocked,true),"Hubi dambiisha");
assert.deepEqual(progress.buildOrderProgress(blocked,false).events,[{status:"Review cart",done:false}]);
assert.equal(progress.paidOrderTotal([blocked]),0);
console.log("  ok   definite minimum failures retain selections, stop retries; exact prior references reconcile without repricing; uncertain responses retry");

diskFull = true;
const placed = await db.createOrder({ ...draft, reference: "third" }, "a");
assert.equal(placed.stored, true, "a confirmed payment must not prompt another submission");
assert.equal(placed.id, "server-third");
await db.purgeUserScopedCaches();
assert.equal(storage.size, 0);
assert.doesNotMatch(readFileSync("app/orders/success.tsx", "utf8"), /clearCart\s*\(/);
console.log("  ok   a confirmed order survives cache failure, sign-out purges local records and receipts never clear the cart");
