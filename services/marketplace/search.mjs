import { createHash } from 'node:crypto';
import { reserve, stopProvider } from './storage.mjs';
import { requestJson } from './http.mjs';
import { parseProductLink } from './product-link.mjs';

// Apify ceilings use micro-USD. API.SH ceilings use whole credits.
// Shipping, SKU verification, image rights and firm prices are not provided by visual matches.
const actors = new Map([
  ['1688', { slug: 'topapi~1688-image-search-scraper', ceiling: 2000,
    options: { includeDetails: false, maxItems: 10, maxImages: 1, excludeAds: true, onePerSupplier: true } }],
  ['yiwugo', { slug: 'tubetext~alibaba-yiwu-image-search', ceiling: 10050, options: { sources: ['yiwugo'] } }],
  ['chinagoods', { slug: 'piotrv1001~chinagoods-image-search-scraper', ceiling: 20050, options: {} }]
]);
const markets = ['1688', 'alibaba', 'yiwugo', 'chinagoods'];

function route(market, kind, limit) {
  if (kind === 'photo' && actors.has(market)) {
    const actor = { provider: 'apify', ...actors.get(market) };
    if (market === '1688') {
      actor.ceiling = 200 * limit;
      actor.options = { ...actor.options, maxItems: limit };
    }
    return actor;
  }
  if (market === 'alibaba' || market === '1688') return { provider: 'apish', ceiling: 1 };
  if (market === 'yiwugo') return { provider: 'apify', slug: 'rel8ble~yiwugo-scraper', ceiling: 800 * limit };
  return null;
}

function request({ provider, slug, ceiling, options, market, kind, needle, limit }, secret) {
  if (provider === 'apify') {
    const url = new URL('https://api.apify.com/v2/actors/' + slug + '/run-sync-get-dataset-items');
    url.search = new URLSearchParams({ maxTotalChargeUsd: (ceiling / 1e6).toFixed(6), restartOnError: 'false',
      limit: String(limit), clean: 'true', timeout: '75', forcePermissionLevel: 'LIMITED_PERMISSIONS' });
    // Only fixed product paths assembled from a numeric ID reach the actor.
    const body = kind === 'photo' ? { imageUrls: [needle], maxResultsPerImage: limit, ...options } : {
      searchTerms: [kind === 'link' ? 'https://en.yiwugo.com/product/detail/' + needle + '.html' : needle],
      maxResultsPerSearch: limit, skipAds: true, scrapeDetails: false
    };
    return [url.href, {
      method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }];
  }
  const path = { text:'search', photo:'image-search', link:'product' }[kind];
  const field = { text:'q', photo:'url', link:market === '1688' ? 'offer_id' : 'id' }[kind];
  const url = new URL('https://api.api.sh/' + market + '/v1/' + path);
  url.searchParams.set(field, needle);
  if (market === '1688' && kind === 'text') url.searchParams.set('relax', '0');
  return [url.href, { method: 'GET', headers: { 'x-api-key': secret } }];
}

function cleanText(value) {
  return typeof value === 'string' ? value.replace(/[\x00-\x1F\x7F<>\u202A-\u202E\u2066-\u2069]/g, '').trim().slice(0, 180) : '';
}

function decimalId(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null;
  return /^[1-9]\d{0,31}$/.test(value) ? String(value) : null;
}

// Keep private sourcing hints separate from approved catalog records. Never expose raw actor output.
function lead(row, market, requiredId) {
  if (!row || typeof row !== 'object' || row.sponsored || row.isAd || row.matchConfidence === 'low' ||
      ['weak_match', 'image_error', 'failed', 'no_matches'].includes(row.status)) return null;
  if (market === 'yiwugo' && row.source && row.source !== 'yiwugo') return null;
  const title = cleanText(row.titleEn) || cleanText(row.title) || cleanText(row.titleZh) || cleanText(row.productName);
  const rawId = row.offerId ?? row.offer_id ?? row.productId ?? row.id;
  const rawLink = row.urlEn ?? row.productUrl ?? row.url;
  const link = parseProductLink(rawLink);
  // Reject rounded JSON numbers. A 19-digit ChinaGoods identifier must arrive as a string.
  const id = rawId == null ? link?.productId : decimalId(rawId);
  if (!title || !id || (requiredId && id !== requiredId)) return null;
  if (rawLink != null && (link?.market !== market || link.productId !== id)) return null;
  const currency = market === 'alibaba' ? 'USD' : 'CNY';
  if ([row.currency, row.price?.currency].some(c => c != null && c !== currency)) return null;
  const tier = row.price_range?.[0] ?? row.price?.tiers?.[0];
  const amount = tier?.price ?? row.priceCNY ?? row.price_min ?? row.priceMin ?? row.price;
  const moq = row.minOrderQuantity ?? row.moq ?? row.min_order_quantity ?? row.min_order?.quantity ?? row.min_order;
  return { id: market + '-' + id, productId: id, title, market, currency, verified: false, purchasable: false,
    marketLink: link?.url ?? null,
    indicativeFrom: typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? amount : null,
    tierMinimum: Number.isSafeInteger(tier?.min_quantity) && tier.min_quantity > 0 ? tier.min_quantity : null,
    minimum: Number.isSafeInteger(moq) && moq > 0 ? moq : cleanText(moq) || null,
    unit: cleanText(row.moqUnit ?? row.min_order?.unit ?? row.unit) || null };
}

function parseSearch({ text, imageRef, link, market = 'auto' }) {
  if (!['auto', ...markets].includes(market) ||
      [text, imageRef, link].filter(value => value !== undefined).length !== 1) throw new Error('Invalid search');
  if (imageRef !== undefined) {
    if (typeof imageRef !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(imageRef)) throw new Error('Private photo reference required');
    return { kind:'photo', market, imageRef };
  }
  const product = parseProductLink(link ?? text);
  if (product) {
    if (market !== 'auto' && market !== product.market) throw new Error('Market mismatch');
    const { market: source, key, productId } = product;
    return { kind:'link', market:source, key, productId };
  }
  // Never route unsupported URLs or share strings to a keyword or URL-aware actor.
  if (link !== undefined || typeof text !== 'string' || text.length > 160 ||
      /[\x00-\x1F\x7F\u202A-\u202E\u2066-\u2069]/.test(text)) throw new Error('Invalid term');
  const q = text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  // Preserve ordinary product dimensions such as 1/2 inch.
  const looksLikeUrl = /[\\:@]|\/\/|(?:^|\s)(?:\/|(?:\d+\.){3}\d+)|[\p{L}\d-]+\.[\p{L}]{2,}/u;
  if (!q || q.length > 160 || looksLikeUrl.test(q.normalize('NFKC'))) throw new Error('Invalid term');
  return { kind:'text', market, text:q };
}

function checkedPhoto(raw, origin) {
  if (typeof raw !== 'string' || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password || url.hash ||
        !/^\/approved\/[A-Za-z0-9_-]{8,128}\.(?:jpe?g|png)$/i.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

function exactOffer(row, query) {
  if (markets.includes(row.market) && row.market !== query.market) return false;
  if (row.marketLink != null) return parseProductLink(row.marketLink)?.key === query.key;
  // A local SKU or database primary key is never treated as an upstream ID.
  return row.market === query.market && decimalId(row.productId) === query.productId;
}

// A staff paste can contain extra share text and tracking parameters. Return only a clean product path.
function cleanOffer(row) {
  if (row.marketLink === undefined) return row;
  const { marketLink, ...offer } = row;
  const link = parseProductLink(marketLink);
  if (link?.key) offer.marketLink = link.url;
  return offer;
}

export function createSearch(db, {
  local, enabled = false, fetcher, authorize, resolvePhoto, photoOrigin, apifyToken, apishKey,
  approvedMarkets = [], limit = 10, allowCompare = false, allowLinkLookup = false, allowYiwugoText = false
} = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('Choose a result limit from 1 to 20');
  if (typeof local !== 'function') throw new Error('An approved local catalog lookup is required');
  const cache = new Map(), flights = new Map();
  const approved = new Set(approvedMarkets);

  async function run(query, context, comparing) {
    const { kind } = query;
    const none = state => ({ state, market:query.market, kind, offers:[] });
    if (kind === 'link' && !query.key) return none('request-quote');
    const rows = await local({ ...query }, context);
    if (!Array.isArray(rows)) throw new Error('Local catalog unavailable');
    const localRows = rows.filter(row => row && (kind !== 'link' || exactOffer(row, query))).map(cleanOffer);
    if (localRows.length) return { state:'local', market:query.market, kind, offers:localRows };
    if (enabled !== true || typeof fetcher !== 'function' || typeof authorize !== 'function' ||
        typeof context?.scope !== 'string' || !context.scope ||
        (comparing && allowCompare !== true) || (kind === 'link' && allowLinkLookup !== true))
      return none('local-only');
    if (context.role !== undefined && !['buyer', 'admin'].includes(context.role)) return none('restricted');

    // Auto uses one provider. A comparison requires a separate, explicit staff request.
    const market = query.market === 'auto' ? '1688' : query.market;
    const cap = kind === 'link' ? 1 : limit;
    const plan = route(market, kind, cap);
    if (!plan || !approved.has(market) ||
        (market === 'yiwugo' && kind === 'text' && allowYiwugoText !== true)) return none('source-off');
    const secret = plan.provider === 'apify' ? apifyToken : apishKey;
    if (typeof secret !== 'string' || !secret.trim()) return none('source-off');
    const source = { market, kind, provider:plan.provider };
    const grant = { ...query, ...source, comparing, ceiling:plan.ceiling, limit:cap };
    if (plan.slug) grant.actor = plan.slug;
    if (await authorize(grant, context) !== true) return none('restricted');
    let needle = query.productId ?? query.text;
    if (kind === 'photo') {
      if (typeof resolvePhoto !== 'function') return none('restricted');
      needle = checkedPhoto(await resolvePhoto(query.imageRef, context), photoOrigin);
      if (!needle) return none('restricted');
    }
    const key = createHash('sha256').update(JSON.stringify([
      context.scope, context.userId, context.role, market, kind, query.imageRef ?? needle
    ])).digest('hex');
    const cached = cache.get(key);
    if (cached?.until > Date.now()) return structuredClone({ ...cached.value, cached:true });
    if (flights.has(key)) return structuredClone(await flights.get(key));
    if (flights.size >= 4) return none('busy');
    const job = { ...plan, market, kind, needle, limit:cap };
    const task = Promise.resolve().then(async () => {
      const reservation = reserve(db, job);
      if (reservation === null) return { ...none('allowance-stop'), ...source };
      let response;
      try {
        const [url, init] = request(job, secret);
        const data = await requestJson(fetcher, url, init, 90_000, 4_000_000);
        if (plan.provider === 'apish' && data?.credits_used !== 1) {
          stopProvider(db, plan.provider);
          throw new Error('Unexpected credit use');
        }
        const items = plan.provider === 'apify' ? data : kind === 'link' ? [data] :
          market === '1688' ? data.items : data.products;
        if (!Array.isArray(items)) throw new Error('Unexpected schema');
        const unique = new Map();
        for (const row of items) {
          const item = lead(row, market, query.productId);
          if (item && !unique.has(item.id)) unique.set(item.id, item);
          if (unique.size === cap) break;
        }
        response = { state:unique.size ? 'review' : 'no-match', offers:[], leads:[...unique.values()] };
        if (plan.provider === 'apish' && typeof data.cached === 'boolean') response.providerCached = data.cached;
      } catch {
        response = none('unavailable');
      }
      Object.assign(response, source, { checkedAt:new Date().toISOString(), cached:false });
      db.prepare('UPDATE meter SET outcome=? WHERE id=?').run(response.state, reservation);
      // Keep reservations even after timeouts, empty responses and failures.
      const ttl = response.state === 'review' ? 900_000 : 60_000;
      if (cache.size >= 128) cache.delete(cache.keys().next().value);
      cache.set(key, { until:Date.now() + ttl, value:response });
      return response;
    });
    flights.set(key, task);
    try { return structuredClone(await task); } finally { flights.delete(key); }
  }

  async function lookup(input, context) {
    return run(parseSearch(input), context, false);
  }

  async function compare({ markets: selected, ...input }, context) {
    if (!Array.isArray(selected) || !selected.length || selected.length > markets.length ||
        new Set(selected).size !== selected.length || !selected.every(m => markets.includes(m)) ||
        Object.keys(input).some(k => !['text','imageRef'].includes(k))) throw new Error('Invalid comparison');
    const query = parseSearch(input);
    if (query.kind === 'link') throw new Error('A link identifies only one market');
    // Validate the whole list before starting. Serialize so a provider stop can protect later calls.
    const results = [];
    for (const market of [...selected]) {
      try { results.push(await run({ ...query, market }, context, true)); }
      catch { results.push({ state:'unavailable', market, kind:query.kind, offers:[] }); }
    }
    return { kind:query.kind, results };
  }
  return { lookup, compare, clearCache: () => cache.clear() };
}
