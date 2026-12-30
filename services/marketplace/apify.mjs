import { orderFields } from './listing-fields.mjs';
import { requestJson } from './http.mjs';

// Community providers. The caller must authorize the source and reserve the full
// ceiling (micro-USD) before lookup. A product match is never a confirmed quote.
export function planApify(market, kind, limit = 10) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) return null;
  if (kind === 'photo') {
    if (market === '1688') return { slug: 'topapi~1688-image-search-scraper', ceiling: 200 * limit };
    if (market === 'yiwugo') return { slug: 'tubetext~alibaba-yiwu-image-search', ceiling: 10_050 };
    if (market === 'chinagoods') return { slug: 'piotrv1001~chinagoods-image-search-scraper', ceiling: 20_050 };
  }
  if (kind === 'link' || kind === 'text') {
    const count = kind === 'link' ? 1 : limit;
    if (market === 'yiwugo') return { slug: 'rel8ble~yiwugo-scraper', ceiling: 800 * count };
    if (market === 'chinagoods') return { slug: 'getascraper~chinagoods-booth-monitor', ceiling: 50 + 880 * count };
  }
  return null;
}

const numericId = /^[1-9]\d{0,31}$/;
const invalidResponse = () => new Error('Unexpected marketplace response');
const plain = value => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 180) || null : null;
const positive = value => Number.isFinite(value) && value > 0 ? value : null;
const yiwugoPage = id => 'https://en.yiwugo.com/product/detail/' + id + '.html';
const chinagoodsPage = id => 'https://en.chinagoods.com/product/' + id;

function input(market, kind, needle, count) {
  if (kind === 'photo') {
    const options = { imageUrls: [needle], maxResultsPerImage: count };
    if (market === '1688') return { ...options, maxItems: count, maxImages: 1,
      includeDetails: false, excludeAds: true, onePerSupplier: true };
    if (market === 'yiwugo') return { ...options, sources: ['yiwugo'], language: 'en' };
    return { ...options, sort: 'best_match' };
  }
  const direct = kind === 'link';
  if (market === 'yiwugo') return {
    searchTerms: [direct ? yiwugoPage(needle) : needle], maxResultsPerSearch: count,
    scrapeDetails: direct, skipAds: true
  };
  // Explicitly suppress the actor's default LED lights query and change tracking.
  return {
    searchKeywords: direct ? [] : [needle], startUrls: direct ? [{ url: chinagoodsPage(needle) }] : [],
    onlyChanged: false, includeProductImages: true, maxItems: count
  };
}

function httpsUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 4096 || !/^https:\/\//i.test(raw) ||
      /[\s\\<>"'\x00-\x1f\x7f]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.username || url.password || url.port || url.hash ? null : url;
  } catch { return null; }
}

const imageHosts = {
  '1688': ['.alicdn.com'],
  yiwugo: ['.yiwugo.com', '.yiwugou.com'],
  chinagoods: ['.chinagoods.com']
};

function productImage(market, raw) {
  const url = httpsUrl(raw);
  if (!url || !imageHosts[market].some(host => url.hostname.endsWith(host))) return null;
  return url.origin + url.pathname;
}

// Only exact listing paths are accepted. Discard affiliate and redirect parameters.
const listingPatterns = {
  '1688': /^https:\/\/detail\.1688\.com\/offer\/(\d+)\.html$/,
  yiwugo: /^https:\/\/(?:www|en)\.yiwugo\.com\/product\/detail\/(\d+)\.html$/,
  chinagoods: /^https:\/\/(?:www|en|e)\.chinagoods\.com\/product\/(?:[\w%-]+_)?(\d+)\/?$/
};

function normalize(row, market, kind, needle) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) throw invalidResponse();
  if (row.sponsored || row.isAd || row.matchConfidence === 'low' ||
      ['weak_match', 'no_match', 'no_matches'].includes(row.status)) return null;
  if (row.status && row.status !== 'ok') throw invalidResponse();
  if (row.currency && row.currency !== 'CNY') return null;
  if (market === 'yiwugo' && kind === 'photo' && row.source && row.source !== 'yiwugo') return null;

  const rawUrl = market === '1688' ? row.detailUrl :
    market === 'yiwugo' ? row.urlEn ?? row.productUrl ?? row.url : row.url;
  const parsed = httpsUrl(rawUrl);
  const path = parsed && parsed.origin + parsed.pathname;
  const urlId = path && listingPatterns[market].exec(path)?.[1];
  // TubeText identifies a Yiwugo product by URL. Other actors provide IDs.
  const rawId = market === '1688' ? row.offerId :
    market === 'yiwugo' && kind === 'photo' ? urlId : row.productId;
  const id = Number.isSafeInteger(rawId) ? String(rawId) : rawId;
  if (typeof id !== 'string' || !numericId.test(id) || (rawUrl != null && urlId !== id) ||
      (kind === 'link' && id !== needle)) throw invalidResponse();
  const title = plain(row.titleEn) ?? plain(row.productName) ?? plain(row.title) ?? plain(row.titleZh);
  if (!title) throw invalidResponse();
  const url = path ?? (market === 'chinagoods' ? chinagoodsPage(id) :
    market === 'yiwugo' ? yiwugoPage(id) : 'https://detail.1688.com/offer/' + id + '.html');
  // The Chinagoods monitor doesn't document its raw price unit. Its image
  // search provider explicitly quotes CNY. Never infer a conversion factor.
  const unpriced = row.priceNegotiable || (market === 'chinagoods' && kind !== 'photo');
  return {
    id, title, url, image: productImage(market, row.image ?? row.imageUrl),
    currency: 'CNY', indicativeFrom: unpriced ? null : positive(row.priceCNY ?? row.priceMin ?? row.price),
    ...orderFields(row),
    seller: plain(row.shopName) ?? plain(row.supplierName) ?? plain(row.supplier?.companyName)
  };
}

// Exclude query photos, signed input URLs and supplier contact details from the response.
const fields = [
  'status', 'source', 'matchConfidence', 'isAd', 'sponsored', 'offerId', 'productId',
  'productName', 'title', 'titleEn', 'titleZh', 'detailUrl', 'urlEn', 'url', 'productUrl',
  'image', 'imageUrl', 'price', 'priceMin', 'priceCNY', 'currency', 'priceNegotiable',
  'moqText', 'moq', 'minOrderQuantity', 'minimumOrderQuantity', 'minOrder', 'min_order', 'min_order_quantity',
  'moqUnit', 'minOrderUnit', 'unit', 'orderIncrement', 'order_increment', 'shopName', 'supplierName', 'supplier'
].join(',');

export async function lookupApify({ market, kind, needle, secret, fetcher, limit = 10 }) {
  const plan = planApify(market, kind, limit);
  if (!plan || typeof fetcher !== 'function' || typeof secret !== 'string' || !secret.trim() ||
      typeof needle !== 'string' || !needle.trim() ||
      (kind === 'photo' && !httpsUrl(needle)) ||
      (kind === 'text' && (needle.length > 160 || /[\x00-\x1f\x7f]|:\/\/|^\s*\/\//.test(needle))) ||
      (kind === 'link' && !numericId.test(needle))) throw new Error('Invalid marketplace lookup');
  const count = kind === 'link' ? 1 : limit;
  const url = new URL('https://api.apify.com/v2/actors/' + plan.slug + '/run-sync-get-dataset-items');
  url.search = new URLSearchParams({
    maxTotalChargeUsd: (plan.ceiling / 1e6).toFixed(6), restartOnError: 'false',
    maxItems: String(count), limit: String(count), fields, clean: 'true',
    timeout: '75', forcePermissionLevel: 'LIMITED_PERMISSIONS'
  });
  const rows = await requestJson(fetcher, url.href, {
    method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(input(market, kind, needle, count))
  }, 90_000, 4_000_000);
  if (!Array.isArray(rows)) throw invalidResponse();
  const items = new Map();
  let malformed = false;
  for (const row of rows) {
    let item;
    try { item = normalize(row, market, kind, needle); }
    catch { malformed = true; continue; }
    if (item && !items.has(item.id)) items.set(item.id, item);
    if (items.size === count) break;
  }
  // Keep usable hits in mixed responses. A changed schema or substituted
  // product ID alone must not appear as a legitimate search with zero hits.
  if (malformed && !items.size) throw invalidResponse();
  return { items: [...items.values()] };
}
