import "./verify-basket-message.mjs";
import "./verify-basket-pdf.mjs";
import assert from "node:assert/strict";
import { priceBasket, hasReviewedBasket } from "../src/lib/basketPricing.ts";

const usd = (amount, quantity = 1) => ({ price_usd_estimated: amount, quantity });
const cny = (amount, quantity = 1) => ({ ...usd(1, quantity), price_cny_snapshot: amount });
// These are server receipts, never a second implementation of its fee policy.
for (const [goods, fee] of [
  [15000,1200], [15007,1201], [27545,2204], [45727,3658], [50000,4000], [50001,3000],
  [50025,3002], [199999,12000], [200000,12000], [200001,10000], [400000,20000],
]) {
  const items = [usd(goods/100)];
  const result = priceBasket(items, 6.66, {goods,fee});
  assert.equal(result.kind, "ready");
  assert.equal(result.fee, fee);
  assert.equal(result.total, goods+fee);
  assert.ok(!("percent" in result));
  for (const quote of [undefined, {goods:goods+1,fee}, ...[0,-1,NaN,1.99,Infinity,goods+1].map(fee=>({goods,fee}))]) {
    const stale = priceBasket(items,6.66,quote);
    assert.equal(stale.kind,"unquoted");
    assert.ok(!("total" in stale));
  }
}
assert.equal(priceBasket([usd(149.99)], 7).missing, 1);
assert.equal(priceBasket([], 7).missing, 15000);
assert.equal(priceBasket([cny(333, 3)], 6.66).goods, 15000);
assert.equal(priceBasket([cny(1, 450)], 3).goods, 15000);
assert.equal(priceBasket([usd(1.005, 100)], 7).goods, 10050);
const mixed=priceBasket([cny(700),{ ...usd(50),price_cny_snapshot:50,product:{marketplace:"dollarstore"}}],7,{goods:15000,fee:1200});
assert.deepEqual(mixed,{kind:"ready",goods:15000,units:[10000,5000],amounts:[10000,5000],unitUSD:[100,50],fee:1200,total:16200});
const example=priceBasket([cny(38,20),cny(55,16),cny(89,2)],6.6,{goods:27545,fee:2204});
assert.equal(example.total,29749);
assert.deepEqual(example.amounts,[11515,13333,2697]);
assert.equal(example.amounts.reduce((s,n)=>s+n,0),example.goods);
assert.equal(hasReviewedBasket({items:example.unitUSD.map((price_usd,i)=>({price_usd,quantity:[20,16,2][i]})),subtotal_usd:275.45,service_fee_usd:22.04,total_usd:297.49}),true);
assert.equal(priceBasket([{...usd(149), shipping: 50, inspection: 5}], 7).kind, "short");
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
  assert.equal(result.kind, cents < 15000 ? "short" : "unquoted");
}
console.log("Verified subtotal rounding, server quote matching, failed quotes, minimums, mixed FX and draft consistency.");
