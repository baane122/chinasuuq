// Runs offline against the same model used by the order detail and tracking routes.
import { mutedNotificationTypes, notificationKey, parseNotificationSettings, subscribeUnreadBadge, refreshUnreadBadge } from "../src/lib/notificationPreferences.ts";
import assert from "node:assert/strict";
import { buildOrderProgress, openOrderValue, paidOrderTotal, paymentLabel } from "../src/lib/orderProgress.ts";

const order = { synced: true, payment_status: "pending", status: "purchasing", total_usd: 30 };
const pending = { ...order, status: "pending", total_usd: 95.55 };
assert.equal(paidOrderTotal([pending]), 0);
assert.equal(openOrderValue([pending, {...pending, synced:false}, {...pending, status:"delivered"},
  {...pending, status:"cancelled"}, {...pending, status:"unrecognized"}]), 95.55);
assert.equal(openOrderValue([pending, {...order, status:"shipped", total_usd:0.15}]), 95.7);
const status = (next, so = false) => buildOrderProgress({ ...order, ...next }, so);
const progress = status({});
assert.equal(paymentLabel("confirmed", false), "Paid");
assert.equal(paymentLabel("refunded", false), "Refunded");
assert.equal(paymentLabel("pending", true), "La sugayo");
assert.equal(progress.current, "Purchasing");
assert.equal(progress.events.find(x => x.status === "Purchased").done, false);
assert.equal(status({status: "in_transit_china"}).events.find(x => x.status === "In warehouse").done, false);
assert.equal(status({status: "warehouse"}).events.find(x => x.status === "Inspection").done, false);
assert.equal(status({status: "cancelled"}).events.length, 1);
assert.equal(status({synced: false}).current, "Waiting to send");
assert.equal(status({status: "unrecognized"}).events.length, 1);
assert.equal(status({status: "delivered"}).events.every(x=>x.done), true);
assert.equal(status({status: "delivered"}, true).current, "La gaarsiiyay");
assert.equal(status({status: "shipped"}).events.find(x=>x.status === "Shipped").done, true, "Shipment status is independent from payment");
assert.equal(paidOrderTotal([order, {...order,payment_status:"paid"}, {...order,status:"cancelled",payment_status:"paid"},
  {...order,payment_status:"refunded"}, {...order,synced:false,payment_status:"paid"}]),30);
console.log("  ok   accurate fulfillment, independent payment, cancellation and unsent orders");

assert.notEqual(notificationKey("a"), notificationKey("b"));
const defaults = parseNotificationSettings("bad json");
assert.deepEqual(mutedNotificationTypes(defaults), ["promotion"]);
const settings = parseNotificationSettings(JSON.stringify({
  promotion: true, shipment: false, payment: false, order_update: "invalid", extra: false,
}));
assert.deepEqual(mutedNotificationTypes(settings), ["shipment"]);
let refreshed = 0;
const off = subscribeUnreadBadge(() => { refreshed++; });
refreshUnreadBadge();
off();
refreshUnreadBadge();
assert.equal(refreshed, 1);
console.log("  ok   badge preferences isolate accounts, accept known types and keep payments visible");
