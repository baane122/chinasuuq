import { describe, expect, it } from "vitest";
import { cents, tier, orderProfit, type FinanceOrder, type Costs } from "../src/lib/admin/order-profit";
const order: FinanceOrder = {id:"a", reference:"CS-1",status:"delivered",payment_status:"confirmed",currency:"USD",subtotal_usd:500,service_fee_usd:40,total_usd:570,amount_paid_usd:570,shipping_estimate_usd:30,created_at:"2026-12-23"};
const costs: Costs = {order_id:"a",supplier_usd:500,logistics_usd:25,payment_usd:3,operations_usd:7,credits_usd:0};
describe("actual order economics",()=>{
 it("strict boundaries, full cart percentage",()=>{
  expect(tier(14999)).toBeNull();
  expect(tier(15000)?.commission).toBe(1200);
  expect(tier(50000)?.commission).toBe(4000);
  expect(tier(50001)?.commission).toBe(3000);
  expect(tier(200000)?.commission).toBe(12000);
  expect(tier(200001)?.commission).toBe(10000);
  expect(tier(250000)?.commission).toBe(12500);
 });
 it("does not invent costs, preserve booked fee",()=>{
  expect(orderProfit({...order,service_fee_usd:25}).fee).toBe(2500);
  expect(orderProfit(order).profit).toBeNull();
  expect(orderProfit(order,{...costs,operations_usd:null}).profit).toBeNull();
  expect(orderProfit(order,costs)).toMatchObject({cost:53500,profit:3500,realized:true});
 });
 it("does not realize partial or cancelled or refunded orders",()=>{
  expect(orderProfit({...order,amount_paid_usd:200},costs).realized).toBe(false);
  expect(orderProfit({...order,status:"cancelled"},costs).excluded).toBe(true);
  expect(orderProfit({...order,payment_status:"refunded"},costs).realized).toBe(false);
 });
 it("strict cents",()=>{
  expect(cents("0")).toBe(0); expect(cents("1.01")).toBe(101);
  for(const val of [null,""," 1","NaN","2.001",-1,Infinity]) expect(cents(val)).toBeNull();
 });
});
