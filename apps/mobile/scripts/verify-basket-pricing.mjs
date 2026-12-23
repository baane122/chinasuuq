import assert from "node:assert/strict";
import { priceBasket, priceCurrentBasket, hasReviewedBasket } from "../src/lib/basketPricing.ts";

const usd = (amount, quantity = 1) => ({ price_usd_estimated: amount, quantity });
assert.deepEqual(priceCurrentBasket([usd(5, 3)], .05), {
  kind: "short", goods: 1500, units: [500], missing: 13500,
});
assert.equal(priceCurrentBasket([usd(2300)], 0).total, 230000);
assert.equal(priceCurrentBasket([usd(149.99)], .05).kind,"short");
assert.equal(priceCurrentBasket([usd(150)], .05).kind,"ready");
assert.equal(priceCurrentBasket([usd(12)], NaN).kind, "invalid");
assert.equal(priceCurrentBasket([usd(0)], .05).kind, "invalid");
const cny = (amount, quantity = 1) => ({ ...usd(1, quantity), price_cny_snapshot: amount });
for (const [amount, kind, fee] of [
  [149.99, "short"], [150, "ready", 1200], [150.07, "ready", 1201],
  [500, "ready", 4000], [500.01, "ready", 3000], [500.25, "ready", 3002],
  [1999.99, "ready", 12000], [2000, "quote"], [4000, "quote"],
]) {
  const result = priceBasket([usd(amount)], 6.66);
  assert.equal(result.kind, kind);
  assert.equal(result.fee, fee);
  if (kind !== "ready") assert.ok(!("total" in result));
  else assert.equal(result.total, Math.round(amount * 100) + fee);
}
assert.equal(priceBasket([usd(149.99)], 7).missing, 1);
assert.equal(priceBasket([], 7).missing, 15000);
assert.equal(priceBasket([cny(333, 3)], 6.66).goods, 15000);
assert.equal(priceBasket([cny(1, 450)], 3).goods, 14850);
assert.equal(priceBasket([cny(1, 450)], 3).kind, "short");
assert.equal(priceBasket([usd(1.005, 100)], 7).goods, 10100);
assert.equal(priceBasket([usd(500), usd(0.01)], 7).percent, 6);
const mixed = priceBasket([cny(700), { ...usd(50), price_cny_snapshot: 50, product: {marketplace: "dollarstore"} }], 7);
assert.deepEqual(mixed, { kind: "ready", goods: 15000, units: [10000, 5000], percent: 8, fee: 1200, total: 16200 });
assert.equal(priceBasket([{...usd(149), shipping: 50, inspection: 5}], 7).kind, "short");
assert.equal(priceBasket([{...usd(500), delivery: 10, duties: 2}], 7).fee, 4000);
for (const line of [usd(0), usd(-1), usd(Infinity), usd(NaN), usd(180, 0.5), usd(150, 100001)]) {
  assert.equal(priceBasket([line], 7).kind, "invalid");
}
assert.equal(priceBasket([cny(700)], 0).kind, "invalid");
const reviewed = { items: [{ quantity: 1, price_usd: 150 }], subtotal_usd: 150, service_fee_usd: 12, total_usd: 162 };
assert.equal(hasReviewedBasket(reviewed), true);
for (const altered of [{service_fee_usd: 0}, {total_usd: 161.99}, {subtotal_usd: 151}, {items: []}]) {
  assert.equal(hasReviewedBasket({...reviewed, ...altered}), false);
}
for (let cents = 1; cents <= 220000; cents++) {
  const result = priceBasket([usd(cents / 100)], 7);
  assert.equal(result.goods, cents);
  if (cents < 15000) assert.equal(result.kind, "short");
  else if (cents >= 200000) assert.equal(result.kind, "quote");
  else {
    assert.equal(result.kind, "ready");
    const expectedFee = Number((BigInt(cents) * (cents <= 50000 ? 8n : 6n) + 50n) / 100n);
    assert.equal(result.fee, expectedFee);
    assert.equal(result.total, cents + expectedFee);
  }
}
console.log("Basket pricing passed every cent from $0.01 to $2,200 plus FX, rounding, mixed sources, stale and invalid orders.");
