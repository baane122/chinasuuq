import { httpsUrl, productUrl, listingImages, plain, positive, orderFields, upperPrice, tierFields } from './listing-fields.mjs';
import { requestJson } from './http.mjs';

// https://api.sh/docs/1688-search, 1688-product, alibaba-search, alibaba-image-search, alibaba-product
// The caller authorizes a source and reserves one credit before each lookup.
const numericId = /^[1-9]\d{0,31}$/;
const problem = () => new Error('Unexpected marketplace response');

function fromTiers(tiers, currency) {
  if (tiers == null) return {};
  if (!Array.isArray(tiers)) throw problem();
  let from = null, to = null;
  for (const tier of tiers) {
    if (tier?.currency != null && tier.currency !== currency) throw problem();
    const amount = positive(tier?.price);
    if (amount && (to === null || amount > to)) to = amount;
    if (amount && (from === null || amount < from)) from = amount;
  }
  return { from, to };
}

function normalize(row, market, requestedId) {
  const domestic = market === '1688';
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw problem();
  if (!requestedId && (row.sponsored || (!domestic && row.supplier?.country && row.supplier.country !== 'CN'))) return null;
  const rawId = domestic ? row.offer_id : row.id;
  const id = typeof rawId === 'string' || Number.isSafeInteger(rawId) ? String(rawId) : '';
  const title = plain(row.title);
  if (!title || !numericId.test(id) || (requestedId && id !== requestedId)) throw problem();
  const currency = domestic ? 'CNY' : 'USD';
  const quotedCurrency = requestedId && !domestic ? row.price?.currency ?? row.currency : row.currency;
  if (quotedCurrency != null && quotedCurrency !== currency) throw problem();
  const tiers = requestedId ? (domestic ? row.price_range : row.price?.tiers) : row.quantity_prices;
  const bounds = requestedId ? fromTiers(tiers, currency) : {};
  const indicativeFrom = requestedId ? bounds.from ?? null : positive(domestic ? row.price : row.price_min);
  const high = requestedId ? bounds.to : row.price_max;
  const order = orderFields(row);
  const seller = domestic ? row.shop?.company ?? row.shop?.name : row.supplier?.name;
  return {
    id, title, ...listingImages(market, row, id),
    url: productUrl(row.url, domestic, id), currency, indicativeFrom,
    ...upperPrice(indicativeFrom, high), ...tierFields(tiers, currency, indicativeFrom, high, order.minimumUnit),
    ...order, seller: plain(seller)
  };
}

export async function lookupApish({ market, kind, needle, secret, fetcher, limit = 10, keyword = false, detail = false }) {
  const domestic = market === '1688';
  const maxItems = keyword && kind === 'text' ? (domestic ? 60 : 48) : 20;
  if ((!domestic && market !== 'alibaba') || !['text', 'photo', 'link'].includes(kind) ||
      (keyword && kind !== 'text') || (detail && kind !== 'link') ||
      typeof fetcher !== 'function' || typeof secret !== 'string' || !secret.trim() ||
      !Number.isInteger(limit) || limit < 1 || limit > maxItems ||
      typeof needle !== 'string' || !needle.trim() ||
      (kind === 'text' && (needle.length > 160 || /[\x00-\x1f\x7f]/.test(needle))) ||
      (kind === 'link' && !numericId.test(needle)) ||
      (kind === 'photo' && (domestic || !httpsUrl(needle)))) throw new Error('Invalid marketplace lookup');

  const resource = { text: 'search', photo: 'image-search', link: 'product' }[kind];
  const url = new URL('https://api.api.sh/' + market + '/v1/' + resource);
  if (kind === 'text') {
    url.searchParams.set('q', needle);
    if (domestic) url.searchParams.set('relax', '0');
    else url.searchParams.set('country', 'CN');
  } else if (kind === 'link') {
    url.searchParams.set(domestic ? 'offer_id' : 'id', needle);
  } else {
    // Signed short-lived URL from the caller's private photo service.
    url.searchParams.set('url', needle);
  }
  if (!keyword) url.searchParams.set('fresh', '1');
  url.searchParams.set('raw', '0');
  const data = await requestJson(fetcher, url.href, {
    method: 'GET', headers: { 'x-api-key': secret }
  }, keyword || detail ? 12_000 : 90_000, 4_000_000);
  if (data?.credits_used !== 1)
    throw Object.assign(new Error('Unexpected credit use'), { code: 'UNEXPECTED_CREDITS' });
  if (data.success === false || (data.cached != null && typeof data.cached !== 'boolean')) throw problem();
  const timestamp = data.fetched_at;
  if (timestamp != null && (typeof timestamp !== 'string' || !Number.isFinite(Date.parse(timestamp)))) throw problem();

  const requestedId = kind === 'link' ? needle : null;
  const rows = requestedId ? [data] : domestic ? data.items : data.products;
  if (!Array.isArray(rows)) throw problem();
  const items = new Map();
  for (const row of rows) {
    let item;
    try {
      item = normalize(row, market, requestedId);
    } catch (err) {
      if (!keyword) throw err;
      continue;
    }
    if (detail && !item?.url) throw problem();
    if (keyword && !item?.url) continue;
    if (item && !items.has(item.id)) items.set(item.id, item);
    if (items.size === limit) break;
  }
  if (keyword && rows.length && !items.size) throw problem();
  return {
    items: [...items.values()], creditsUsed: data.credits_used, cached: data.cached ?? null,
    fetchedAt: timestamp == null ? null : new Date(timestamp).toISOString()
  };
}
