// Keyword searches only. Never send the provider guest tokens, product links or photos.
// https://dataguru.cc/documentation/1688-product-search/
// https://dataguru.cc/documentation/alibaba-product-search/
import { requestJson } from './http.mjs';
import { productUrl, photo, plain, positive, orderFields, upperPrice } from './listing-fields.mjs';

export const keywordCost = Object.freeze({ '1688': 700, alibaba: 600 }); // micro-USD for one page

export async function lookupDataGuru({ market, kind, needle, secret, fetcher, limit = 20 }) {
  if (kind !== 'text' || !Object.hasOwn(keywordCost, market) || typeof fetcher !== 'function' ||
      typeof secret !== 'string' || !secret || /\s/.test(secret) ||
      typeof needle !== 'string' || !needle.trim() || needle.length > 160 ||
      !Number.isInteger(limit) || limit < 1 || limit > (market === '1688' ? 20 : 40)) throw Error('Invalid keyword request');

  const domestic = market === '1688';
  const body = domestic
    ? { query: needle, location: 'CN', page: 1, limit }
    : { query: needle, location: 'US', limit: 40 }; // One request even when filtering suppliers.
  const data = await requestJson(fetcher, 'https://api.dataguru.cc/api/v1/' + market + '/products/search', {
    method: 'POST', body: JSON.stringify(body),
    headers: { Authorization: 'Api-Key ' + secret, 'Content-Type': 'application/json' },
  }, 8000, 2_000_000);

  const rows = domestic ? data?.products : data?.results;
  if (!Array.isArray(rows) || rows.length > body.limit || data.error || data.success === false ||
      typeof data.query !== 'string' || data.query.trim().toLowerCase() !== needle.trim().toLowerCase())
    throw Error('Unexpected search response');
  const items = new Map();
  for (const row of rows) {
    if (!row || row.sponsored || (!domestic && row.supplier?.country !== 'CN')) continue;
    const rawId = domestic ? row.offer_id : row.product_id;
    const id = typeof rawId === 'string' || Number.isSafeInteger(rawId) ? String(rawId) : '';
    const title = plain(row.title);
    const url = productUrl(row.url, domestic, id);
    const currency = domestic ? row.currency : row.price?.currency;
    if (!title || !url || !/^[1-9]\d{4,31}$/.test(id) || items.has(id) ||
        currency !== (domestic ? 'CNY' : 'USD')) continue;
    items.set(id, {
      id, title, url, currency, image: photo(row.image) ?? photo(row.images?.[0]),
      indicativeFrom: positive(domestic ? row.price : row.price.min_price),
      ...upperPrice(row.price?.min_price, row.price?.max_price),
      ...orderFields(row),
      seller: plain(row.supplier?.name),
    });
    if (items.size === limit) break;
  }
  if (rows.length && !items.size) throw Error('No verifiable listings');
  return { items: [...items.values()] };
}
