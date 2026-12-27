// Free-only mobile gateway. All prices are maximum reservations in millionths of USD.
import { requestJson } from './http.mjs';
import { parseProductLink } from './product-link.mjs';

const routes = {
  1688: {
    text: ['scrapewise~alibaba-1688-scraper', '0.1.60', 3000],
    link: ['blueskyscraper~1688-scraper', '0.1.188', 10000],
    photo: ['topapi~1688-image-search-scraper', '0.1.18', 2000],
  },
  alibaba: {
    text: ['axlymxp~alibaba-product-scraper', '1.0.2', 14000],
    link: ['axlymxp~alibaba-product-scraper', '1.0.2', 14000],
    photo: ['tubetext~alibaba-yiwu-image-search', '1.0.30', 12000],
  },
  chinagoods: {
    text: ['getascraper~chinagoods-booth-monitor', '0.1.7', 4000],
    photo: ['piotrv1001~chinagoods-image-search-scraper', '0.0.4', 22000],
  },
  yiwugo: {
    text: ['rel8ble~yiwugo-scraper', '1.0.11', 2400],
    link: ['rel8ble~yiwugo-scraper', '1.0.11', 800],
    photo: ['tubetext~alibaba-yiwu-image-search', '1.0.30', 12000],
  },
};
const secondary = ['s_actors~1688-scraper', '0.1.10', 1000];

export function mobilePlan(market, kind) {
  const primary = routes[market]?.[kind];
  if (!primary) return null;
  const backup = market === '1688' && kind === 'text' ? secondary : null;
  return { primary, backup, ceiling: primary[2] + (backup?.[2] ?? 0) };
}

export async function freeAccount(secret, fetcher) {
  const get = (s) =>
    requestJson(
      fetcher,
      'https://api.apify.com/v2/users/me' + s,
      { method: 'GET', headers: { Authorization: 'Bearer ' + secret } },
      5000,
      256000,
    );
  try {
    const [a, b] = await Promise.all([get(''), get('/limits')]);
    const plan = a.data?.plan;
    const { limits, current, monthlyUsageCycle } = b.data;
    const max = limits.maxMonthlyUsageUsd,
      used = current.monthlyUsageUsd;
    return (
      (plan?.id === 'FREE' || (!plan?.id && plan?.name === 'Free')) &&
      Number.isFinite(max) &&
      max > 0 &&
      max <= 5 &&
      Number.isFinite(used) &&
      used >= 0 &&
      used + 0.25 < max &&
      Date.parse(monthlyUsageCycle.endAt) > Date.now() + 120000
    );
  } catch {
    return false;
  }
}

function payload(m, k, q, n, backup) {
  if (backup) return { searchQueries: [q], maxItems: Math.min(n, 2), includeDetails: false };
  if (k === 'photo') {
    const image = { imageUrls: [q], maxResultsPerImage: n };
    if (m === '1688')
      return {
        ...image,
        maxItems: n,
        maxImages: 1,
        includeDetails: false,
        excludeAds: true,
        onePerSupplier: true,
      };
    if (m === 'chinagoods') return { ...image, sort: 'best_match' };
    return { ...image, sources: [m], language: 'en' };
  }
  const link = k === 'link';
  if (m === '1688')
    return link
      ? {
          mode: 'details',
          productUrls: ['https://detail.1688.com/offer/' + q + '.html'],
          keywords: [],
          maxResultsPerInput: 1,
        }
      : { keywords: [q], maxItems: n, maxItemsPerKeyword: n, includeDetails: false, excludeAds: true };
  if (m === 'alibaba')
    return {
      mode: 'products',
      searchQueries: link ? [] : [q],
      startUrls: link ? [{ url: 'https://www.alibaba.com/product-detail/p_' + q + '.html' }] : [],
      maxItemsPerQuery: n,
      maxItems: n,
      includeDetails: link,
    };
  if (m === 'yiwugo')
    return {
      searchTerms: [link ? 'https://en.yiwugo.com/product/detail/' + q + '.html' : q],
      maxResultsPerSearch: n,
      scrapeDetails: link,
      skipAds: true,
    };
  return { searchKeywords: [q], startUrls: [], onlyChanged: false, includeProductImages: true, maxItems: n };
}

const str = (x) =>
  typeof x === 'string'
    ? x
        .replace(/[\x00-\x1f<>\u202a-\u202e\u2066-\u2069]/g, ' ')
        .trim()
        .slice(0, 160)
    : '';
const positive = (x) => (Number.isFinite(x) && x > 0 ? x : null);
function photo(m, s) {
  try {
    const u = new URL(s);
    const domains = { yiwugo: ['yiwugo.com', 'yiwugou.com'], chinagoods: ['chinagoods.com'] }[m] ?? [
      'alicdn.com',
    ];
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      domains.some((d) => u.hostname.endsWith('.' + d))
    )
      return u.origin + u.pathname;
  } catch {}
  return null;
}
function readRows(rows, m, k, q, n) {
  const out = new Map();
  for (const r of rows) {
    if (
      !r ||
      r.error ||
      r.errorCode ||
      r.type === 'error' ||
      r.sponsored ||
      r.isAd ||
      r.matchConfidence === 'low' ||
      ['failed', 'error', 'weak_match', 'no_match', 'no_matches'].includes(r.status)
    )
      continue;
    if (k === 'photo' && ['alibaba', 'yiwugo'].includes(m) && r.source && r.source !== m) continue;
    const rawUrl = (m === 'yiwugo' ? r.urlEn : null) ?? r.url ?? r.detailUrl ?? r.productUrl ?? r.offerUrl;
    const link = parseProductLink(rawUrl);
    if (rawUrl != null && (!link?.productId || link.market !== m)) continue;
    const raw = r.productId ?? r.offerId ?? (k === 'photo' ? link?.productId : null);
    const id = Number.isSafeInteger(raw) ? String(raw) : raw;
    const title = str(r.titleEn) || str(r.title) || str(r.productName) || str(r.titleZh);
    if (
      typeof id !== 'string' ||
      !/^[1-9]\d{4,31}$/.test(id) ||
      !title ||
      (k === 'link' && q !== id) ||
      (link && link.productId !== id)
    )
      continue;
    if (!link && !['chinagoods', 'yiwugo'].includes(m)) continue;
    const url =
      link?.url ??
      (m === 'yiwugo'
        ? 'https://en.yiwugo.com/product/detail/' + id + '.html'
        : 'https://en.chinagoods.com/product/' + id);
    const currency = m === 'alibaba' ? 'USD' : 'CNY';
    const quoted = currency === 'USD' ? ['USD', '$', 'US$'].includes(r.currency) : r.currency === 'CNY';
    const price =
      quoted && !r.priceNegotiable && !(m === 'chinagoods' && k !== 'photo')
        ? positive(r.priceMin ?? r.priceCNY ?? r.priceCny ?? r.price)
        : null;
    out.set(id, {
      id,
      title,
      url,
      image: photo(m, r.image ?? r.imageUrl ?? r.images?.[0]),
      currency,
      indicativeFrom: price,
      minimum: positive(r.minOrderQuantity ?? r.minimumOrderQuantity ?? r.moq),
      seller: str(r.shopName) || str(r.supplierName) || null,
    });
    if (out.size >= n) break;
  }
  return [...out.values()];
}

export async function lookupMobile({ market, kind, needle, secret, limit, fetcher, canRetry }) {
  const plan = mobilePlan(market, kind);
  if (!plan) throw Error('unsupported');
  const n = Math.min(limit, kind === 'link' ? 1 : kind === 'photo' ? 5 : 3);
  for (const route of [plan.primary, plan.backup].filter(Boolean)) {
    const backup = route === plan.backup;
    if (backup && !(await canRetry())) throw Error('stopped');
    const [actor, build, cap] = route;
    const u = new URL('https://api.apify.com/v2/actors/' + actor + '/run-sync-get-dataset-items');
    u.search = new URLSearchParams({
      build,
      maxTotalChargeUsd: (cap / 1e6).toFixed(6),
      restartOnError: 'false',
      limit: '5',
      clean: 'true',
      timeout: '35',
      forcePermissionLevel: 'LIMITED_PERMISSIONS',
    });
    let status = 0;
    try {
      const rows = await requestJson(
        async (...args) => {
          const r = await fetcher(...args);
          status = r.status;
          return r;
        },
        u.href,
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload(market, kind, needle, n, backup)),
        },
        39000,
        4000000,
      );
      if (!Array.isArray(rows)) throw Error('invalid');
      const items = readRows(rows, market, kind, needle, n);
      if (items.length) return { items };
      if (!rows.length && (backup || !plan.backup)) return { items: [] };
    } catch {
      if (status >= 300 && status < 500 && status !== 408) throw Error('provider refused');
    }
  }
  throw Error('no verified products');
}
