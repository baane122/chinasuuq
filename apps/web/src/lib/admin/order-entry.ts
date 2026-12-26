import { tier } from "./order-profit";

// Keep calculations in cents. A draft contains no payment or pre-verified funds.
export type EntryLine = { key: number; name: string; qty: string; price: string };

function cents(value: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(value)) throw new Error("Use positive USD amounts with up to two decimal places.");
  return Math.round(Number(value) * 100);
}

export function orderAmounts(lines: EntryLine[], freight: string, service: string) {
  if (!lines.length) throw new Error("Add at least one item.");
  let subtotal = 0;
  const items = lines.map(({ name, qty, price }) => {
    const quantity = Number(qty);
    if (!name.trim()) throw new Error("Enter a product name for each item.");
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999999) {
      throw new Error("Enter a whole quantity between 1 and 999,999.");
    }
    const unit = cents(price);
    if (unit === 0) throw new Error("Each item needs a price above zero.");
    subtotal += unit * quantity;
    return { product_name: name.trim(), quantity, unit_price: unit / 100 };
  });
  const shipping = cents(freight || "0");
  const fee = service === "" ? (tier(subtotal)?.commission ?? 0) : cents(service);
  const total = subtotal + shipping + fee;
  if (!Number.isSafeInteger(total)) throw new Error("Order total is too large.");
  return { items, subtotal_usd: subtotal / 100, shipping_estimate_usd: shipping / 100,
    service_fee_usd: fee / 100, total_usd: total / 100, balance_due_usd: total / 100 };
}
