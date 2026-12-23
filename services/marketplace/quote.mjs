// Server-side monetary rules. Prices, quantities, approvals and logistics are server records.
function int(value, name, min = 0, max = 1_000_000_000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

export function priceBasket({ lines, freightCents = 0, dutiesCents = 0, inspectionCents = 0,
  consolidationCents = 0, repackingCents = 0, negotiatedBps = null }) {
  if (!Array.isArray(lines) || lines.length > 500) throw new Error('Invalid basket');
  let goodsCents = 0;
  for (const { unitCents, quantity, min = 1 } of lines) {
    const units = int(quantity, 'quantity', int(min, 'minimum', 1), 1_000_000);
    goodsCents = int(goodsCents + int(unitCents, 'unit price', 1) * units, 'goods total');
  }
  const extrasCents = [freightCents, dutiesCents, inspectionCents, consolidationCents, repackingCents]
    .reduce((sum, amount) => sum + int(amount, 'extra charge'), 0);
  const base = { currency: 'USD', goodsCents, extrasCents, gapCents: Math.max(0, 15_000 - goodsCents) };
  if (base.gapCents) return { ...base, state: 'minimum' };
  if (goodsCents >= 200_000 && negotiatedBps === null)
    return { ...base, state: 'quote-required', minBps: 400, maxBps: 500 };
  const bps = goodsCents <= 50_000 ? 800 : goodsCents < 200_000 ? 600
    : int(negotiatedBps, 'approved negotiated rate', 400, 500);
  const feeCents = Math.floor((goodsCents * bps + 5_000) / 10_000);
  return { ...base, state: 'priced', bps, feeCents, totalCents: int(goodsCents + feeCents + extrasCents, 'order total') };
}

export function formatUsd(cents) {
  int(cents, 'amount');
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

// Reject scientific notation, locale separators and fractional cents.
export function parseUsd(value) {
  if (!['string', 'number'].includes(typeof value) || !/^\d{1,9}(?:\.\d{1,2})?$/.test(String(value)))
    throw new Error('Invalid provider amount');
  const [whole, fraction = ''] = String(value).split('.');
  return int(Number(whole) * 100 + Number(fraction.padEnd(2, '0')), 'provider amount', 1);
}
