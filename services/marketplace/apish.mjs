import { requestJson } from './http.mjs';

// https://api.sh/docs/1688-search, 1688-product, alibaba-search, alibaba-image-search, alibaba-product
// The caller authorizes a source and reserves one credit before each lookup.
const numericId = /^[1-9]\d{0,31}$/;
const problem = () => new Error('Unexpected marketplace response');

function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^https:\/\//i.test(value) ||
      /[\s\\<>"'\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.port || url.username || url.password || url.hash) return null;
    return url;
  } catch { return null; }
}

function productUrl(value, domestic, id) {
  const url = httpsUrl(value);
  if (!url) return null;
  const match = domestic
    ? url.hostname === 'detail.1688.com' && /^\/offer\/(\d+)\.html$/.exec(url.pathname)
    : ['www.alibaba.com', 'alibaba.com', 'm.alibaba.com'].includes(url.hostname) &&
      /^\/product-detail\/(?:[\w%-]+_)?(\d+)\.html$/.exec(url.pathname);
  // Keep only the product page. Discard tracking and external redirect parameters.
  return match && match[1] === id ? url.origin + url.pathname : null;
}

function photo(value) {
  const url = httpsUrl(value);
  return url?.hostname.endsWith('.alicdn.com') ? url.href : null;
}

const plain = value => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 180) || null : null;
const positive = n => Number.isFinite(n) && n > 0 ? n : null;

function fromTiers(tiers) {
  if (tiers == null) return null;
  if (!Array.isArray(tiers)) throw problem();
  let from = null;
  for (const tier of tiers) {
    const amount = positive(tier?.price);
    if (amount && (from === null || amount < from)) from = amount;
  }
  return from;
}

function normalize(row, domestic, requestedId) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw problem();
  if (!requestedId && (row.sponsored || (!domestic && row.supplier?.country && row.supplier.country !== 'CN'))) return null;
  const rawId = domestic ? row.offer_id : row.id;
  const id = typeof rawId === 'string' || Number.isSafeInteger(rawId) ? String(rawId) : '';
  const title = plain(row.title);
  if (!title || !numericId.test(id) || (requestedId && id !== requestedId)) throw problem();
  const currency = domestic ? 'CNY' : 'USD';
  const quotedCurrency = requestedId && !domestic ? row.price?.currency ?? row.currency : row.currency;
  if (quotedCurrency != null && quotedCurrency !== currency) throw problem();
  const indicativeFrom = requestedId
    ? fromTiers(domestic ? row.price_range : row.price?.tiers)
    : positive(domestic ? row.price : row.price_min);
  const minimum = domestic ? row.min_order_quantity ?? row.min_order : row.min_order?.quantity ?? row.min_order;
  const seller = domestic ? row.shop?.company ?? row.shop?.name : row.supplier?.name;
  return {
    id, title, image: photo(row.image) ?? photo(row.images?.[0]),
    url: productUrl(row.url, domestic, id), currency, indicativeFrom,
    minimum: positive(minimum) ?? plain(minimum), seller: plain(seller)
  };
}

export async function lookupApish({ market, kind, needle, secret, fetcher, limit = 10 }) {
  const domestic = market === '1688';
  if ((!domestic && market !== 'alibaba') || !['text', 'photo', 'link'].includes(kind) ||
      typeof fetcher !== 'function' || typeof secret !== 'string' || !secret.trim() ||
      !Number.isInteger(limit) || limit < 1 || limit > 20 ||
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
  url.searchParams.set('fresh', '1');
  url.searchParams.set('raw', '0');
  const data = await requestJson(fetcher, url.href, {
    method: 'GET', headers: { 'x-api-key': secret }
  }, 90_000, 4_000_000);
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
    const item = normalize(row, domestic, requestedId);
    if (item && !items.has(item.id)) items.set(item.id, item);
    if (items.size === limit) break;
  }
  return {
    items: [...items.values()], creditsUsed: data.credits_used, cached: data.cached ?? null,
    fetchedAt: timestamp == null ? null : new Date(timestamp).toISOString()
  };
}
