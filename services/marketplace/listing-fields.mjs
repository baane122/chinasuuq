import { productImages } from './product-images.mjs';

export function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^https:\/\//i.test(value) ||
      /[\s\\<>"'\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.port || url.username || url.password || url.hash) return null;
    return url;
  } catch { return null; }
}

export function productUrl(value, domestic, id) {
  const url = httpsUrl(value);
  if (!url) return null;
  const match = domestic
    ? url.hostname === 'detail.1688.com' && /^\/offer\/(\d+)\.html$/.exec(url.pathname)
    : ['www.alibaba.com', 'alibaba.com', 'm.alibaba.com'].includes(url.hostname) &&
      /^\/product-detail\/(?:[\w%-]+_)?(\d+)\.html$/.exec(url.pathname);
  // Keep only the product page. Discard tracking and external redirect parameters.
  return match && match[1] === id ? url.origin + url.pathname : null;
}

// The legacy cover remains usable by older clients. Only advertise a gallery
// if the supplier actually returned multiple distinct product photos.
export function listingImages(market, row, productId) {
  // A few suppliers identify the listing by a plain id or its verified URL.
  // Pass that ID along so nested detail images from another item are ignored.
  const images = productImages(market, productId == null ? row : { ...row, productId });
  return images.length > 1 ? { image: images[0], images } : { image: images[0] ?? null };
}

export const plain = value => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 180) || null : null;
export const positive = n => Number.isFinite(n) && n > 0 ? n : null;

// Only interpret explicit supplier ordering fields. A model number, number sold,
// bulk price threshold or pack description does not establish a minimum order.
const count = n => Number.isSafeInteger(n) && n > 0 && n <= 100_000;
const unitPattern = /^(?:pcs?|pieces?|units?|pairs?|sets?|kits?|boxes|box|cartons?|bags?|packs?|packets?|bundles?|lots?|dozens?|rolls?|bottles?|cases?|sheets?|kilograms?|kgs?|g|grams?|tons?|tonnes?|m|met(?:er|re)s?|yards?|lit(?:er|re)s?|square met(?:er|re)s?|m2|个|件|只|双|套|台|箱|盒|包|组|对|条|张|袋|支|瓶|米|码|卷|千克|公斤|克|吨|升|平方米)$/iu;
const minimumPattern = /^(?:(?:moq|min(?:imum)?\.? *(?:order|purchase|qty|quantity)(?: *(?:quantity|qty))?|(?:最小)?起[订批购]量?) *[:=]? *)?(?:(?:≥|>=) *)?([1-9]\d{0,2},\d{3}|[1-9]\d{0,5}) *(.*?)(?: *(?:起[批订购售]?|以上|minimum|\(min\.? order\)))?$/iu;

function unitKey(unit) {
  if (typeof unit !== 'string' || !unitPattern.test(unit.trim())) return null;
  return unit.trim().toLowerCase().replace(/^boxes$/, 'box').replace(/s$/, '')
    .replace(/^(pc|件|个|只|条)$/, 'piece').replace(/^(套)$/, 'set').replace(/^(双)$/, 'pair')
    .replace(/^(千克|公斤|kilogram)$/, 'kg').replace(/^(米|metre|meter)$/, 'm');
}

function parseMinimum(raw) {
  if (count(raw)) return { amount: raw, minimum: raw };
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const found = minimumPattern.exec(raw.normalize('NFKC').trim().replace(/ +/g, ' '));
  if (!found) return null;
  const amount = Number(found[1].replace(',', ''));
  const unit = found[2];
  if (!count(amount) || (unit && !unitPattern.test(unit))) return null;
  return { amount, unit, minimum: unit ? amount + ' ' + unit : amount };
}

export function orderFields(row) {
  const fields = [row.min_order_quantity, row.min_order, row.minOrderQuantity,
    row.minimumOrderQuantity, row.minOrder, row.moq, row.moqText].filter(x => x != null && x !== '');
  const readings = fields.map(value => parseMinimum(value?.quantity ?? value));
  const [reading] = readings;
  const units = [...fields.map(value => value?.unit), row.moqUnit, row.minOrderUnit,
    row.unit, row.price?.unit].filter(value => value != null && value !== '');
  const unit = units[0] ?? (reading?.unit ? null : readings.find(value => value?.unit)?.unit);
  const types = new Set([...units, ...readings.map(v => v?.unit).filter(Boolean)].map(unitKey));
  const step = row.order_increment ?? row.orderIncrement;
  // Ambiguous or unsafe constraints stay unknown so checkout can request a
  // product detail check instead of silently allowing single-unit orders.
  if (!reading || readings.some(r => r && reading.amount !== r.amount) ||
      (step != null && !count(step)) || (row.orderIncrement != null && row.orderIncrement !== step) ||
      types.has(null) || types.size > 1)
    return { minimum: null };
  return {
    minimum: reading.minimum,
    ...(unit ? { minimumUnit: unit.trim() } : {}),
    ...(step ? { orderIncrement: step } : {}),
  };
}

export function upperPrice(low, high) {
  return positive(low) && positive(high) && high > low ? { indicativeTo: high } : {};
}

// Accept only distinct, non-overlapping supplier breaks in the line currency.
// 1688 variants can share a starting quantity at different prices. Such a range
// is useful for an estimate, but it is not a quantity discount.
export function tierFields(raw, currency, low, high, unit) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 50 || !positive(low)) return {};
  const types = new Set(unit ? [unitKey(unit)] : []);
  const tiers = [];
  for (const row of raw) {
    if (!count(row?.min_quantity) || (row.max_quantity != null &&
        (!Number.isSafeInteger(row.max_quantity) || row.max_quantity < row.min_quantity)) ||
        !positive(row.price) || row.price < low || (positive(high) && row.price > high) ||
        (row.currency != null && row.currency !== currency)) return {};
    if (row.unit != null) types.add(unitKey(row.unit));
    if (types.has(null) || types.size > 1) return {};
    tiers.push({ minQty: row.min_quantity, maxQty: row.max_quantity ?? null, price: row.price });
  }
  tiers.sort((a, b) => a.minQty - b.minQty);
  for (let i = 1; i < tiers.length; i++) {
    const prev = tiers[i - 1];
    if (prev.minQty === tiers[i].minQty || (prev.maxQty != null && prev.maxQty >= tiers[i].minQty))
      return {};
    prev.maxQty ??= tiers[i].minQty - 1;
  }
  return { priceTiers: tiers };
}
