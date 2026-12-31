import { createHash } from 'node:crypto';
import { markets, parseMarketplaceInput } from './marketplace-input.mjs';
import { lookupApish } from './apish.mjs';
import { planApify, lookupApify } from './apify.mjs';
import { mobilePlan, freeAccount, lookupMobile } from './mobile-apify.mjs';
import { lookupDataGuru, keywordCost } from './dataguru.mjs';
import { budgetFor, reserve, stopProvider } from './storage.mjs';

const empty = (market, state) => ({ market, state, items: [], cached: false, fetchedAt: null });
const digest = (x) => createHash('sha256').update(x).digest('hex');

// One source per exact URL, independent jobs for text or photo. This customer
// endpoint never reads the sample catalog or the private staff-only leads API.
export function createMarketplaceSearch(
  db,
  {
    approvedMarkets = [],
    approvedImages = [],
    photoMarkets = [],
    keywordProvider = null,
    fullKeywordPage = false,
    dataGuruKey,
    sharedKeywords = [],
    apishKey,
    apifyToken,
    apifyOnly = false,
    yiwugoApproved = false,
    photos = null,
    fetcher = globalThis.fetch,
    limit = 5,
  } = {},
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) throw Error('Invalid result limit');
  const approved = new Set(approvedMarkets);
  if (apifyOnly && !yiwugoApproved) approved.delete('yiwugo');
  // Only explicitly curated public terms can share supplier results across guests.
  const shared = new Set(sharedKeywords);
  const keywordMarkets = ['1688', 'alibaba'].filter(id => approved.has(id));
  let keywordRunning = 0;
  if (keywordProvider && !['dataguru', 'apish'].includes(keywordProvider))
    throw Error('Invalid keyword provider');
  let running = 0,
    checking = null;
  const ready = () => {
    if (!apifyOnly) return Promise.resolve(true);
    if (!apifyToken) return Promise.resolve(false);
    if (!checking)
      checking = freeAccount(apifyToken, fetcher).finally(() => {
        checking = null;
      });
    return checking;
  };
  const showImages = new Set(approvedImages);
  const photoAllowed = new Set(photoMarkets);
  const flights = new Map(),
    cache = new Map();

  function plan(market, kind) {
    if (!approved.has(market)) return empty(market, 'source-off');
    // An explicit product link can fill a missing keyword MOQ. No background
    // lookups, fallback actor, or shared guest cache for individual products.
    // In both keyword modes API.SH details need their own key and credit grant.
    if (keywordProvider && kind === 'link' && keywordMarkets.includes(market)) {
      return apishKey?.trim()
        ? { market, kind, provider: 'apish', secret: apishKey, ceiling: 1, detail: true }
        : empty(market, 'source-off');
    }
    if (keywordProvider && kind === 'text') {
      const secret = keywordProvider === 'dataguru' ? dataGuruKey : apishKey;
      if (!keywordMarkets.includes(market) || !secret?.trim()) return empty(market, 'source-off');
      const ceiling = keywordProvider === 'dataguru' ? keywordCost[market] : 1;
      return { market, kind, provider: keywordProvider, secret, ceiling, keyword: true };
    }
    const actor = apifyOnly ? mobilePlan(market, kind) : planApify(market, kind, limit);
    if (apifyOnly && !actor) return empty(market, 'source-off');
    const provider = actor ? 'apify' : 'apish';
    const secret = actor ? apifyToken : apishKey;
    if (!secret?.trim()) return empty(market, 'source-off');
    if (kind === 'photo' && (!photoAllowed.has(market) || !photos)) return empty(market, 'photo-off');
    return { market, kind, provider, secret, ceiling: actor?.ceiling ?? 1 };
  }
  async function retrieve(job, needle) {
    if (job.keyword || job.detail) {
      if (keywordRunning >= 5) return empty(job.market, 'busy');
      keywordRunning++;
      try { return await call(job, needle); }
      finally { keywordRunning--; }
    }
    if (!apifyOnly) return call(job, needle);
    if (running >= 2) return empty(job.market, 'busy');
    running++;
    try {
      return await call(job, needle);
    } finally {
      running--;
    }
  }
  async function call(job, needle) {
    const { market, provider } = job;
    const reservation = reserve(db, job);
    if (reservation === null) return empty(market, 'allowance-stop');
    let source;
    try {
      const canRetry = async () => {
        if (!(await ready())) return false;
        const budget = budgetFor(db, provider);
        return budget?.expires_at > Date.now() + 120000 && budget.granted > budget.reserved;
      };
      const lookup = job.keyword || job.detail
        ? provider === 'dataguru' ? lookupDataGuru : lookupApish
        : apifyOnly ? lookupMobile : provider === 'apify' ? lookupApify : lookupApish;
      // The larger page is opt-in for compatible keyword clients only.
      // Never expand a per-result actor's reservation, photo or detail lookup.
      const pageLimit = job.keyword && fullKeywordPage
        ? (provider === 'dataguru' ? (market === '1688' ? 20 : 40) : (market === '1688' ? 60 : 48))
        : limit;
      const result = await lookup({ ...job, fetcher, limit: pageLimit, needle, canRetry });
      // Apply the display-rights gate before either private or public caching.
      const items = result.items.map(({ image, images, ...row }) => ({
        ...row,
        market,
        image: showImages.has(market) ? image : null,
        ...(showImages.has(market) && images ? { images } : {}),
      }));
      source = {
        market,
        state: items.length ? 'results' : 'no-match',
        items,
        cached: !!result.cached,
        fetchedAt: result.fetchedAt ?? (result.cached ? null : new Date().toISOString()),
      };
    } catch (e) {
      if (e?.code === 'UNEXPECTED_CREDITS') stopProvider(db, provider);
      source = empty(market, 'unavailable');
    }
    db.prepare('UPDATE meter SET outcome=? WHERE id=?').run(source.state, reservation);
    return source;
  }

  function cacheKey(job, needle, fingerprint, scope) {
    return job.keyword && shared.has(needle.toLowerCase())
      ? digest(JSON.stringify(['public-keyword', job.provider, job.market, needle.toLowerCase()]))
      : digest(JSON.stringify([scope, job.market, job.kind, fingerprint]));
  }

  async function fetchSource(job, needle, fingerprint, scope) {
    if (job.state) return job;
    const isShared = job.keyword && shared.has(needle.toLowerCase());
    const key = cacheKey(job, needle, fingerprint, scope);
    const cached = cache.get(key);
    if (cached?.until > Date.now()) return { ...cached.source, cached: true };
    if (flights.has(key)) return flights.get(key);
    if (flights.size >= 16) return empty(job.market, 'busy');
    const task = retrieve(job, needle)
      .then((source) => {
        // Shared entries contain only the sanitized public source. Links, private
        // phrases and photos remain scoped to the requesting guest.
        const ttl = source.state === 'results' ? (isShared ? 900000 : 120000)
          : source.state === 'no-match' ? 15000 : 0;
        if (!ttl) return source;
        if (cache.size >= 256) cache.delete(cache.keys().next().value);
        cache.set(key, { source, until: Date.now() + ttl });
        return source;
      })
      .catch(() => empty(job.market, 'unavailable'))
      .finally(() => flights.delete(key));
    flights.set(key, task);
    return task;
  }

  async function search(input, scope, authorizedPhotos) {
    if (!scope || typeof scope !== 'string') throw new Error('Guest session required');
    const { kind, market, needle, bytes } = parseMarketplaceInput(input);
    // The customer keyword path never buys a second page or a fallback.
    if (keywordProvider && kind === 'text') {
      const fingerprint = digest(needle);
      if (market === 'auto') {
        // Compare whatever this guest or the approved public catalogue already
        // has. Never buy a second source when reopening the All tab.
        const hits = [];
        for (const id of keywordMarkets) {
          const job = plan(id, kind);
          if (job.state) continue;
          const hit = cache.get(cacheKey(job, needle, fingerprint, scope));
          if (hit?.until > Date.now() && hit.source.state === 'results')
            hits.push({ ...hit.source, cached: true });
        }
        if (hits.length) return structuredClone({ kind, sources: hits });
      }
      const chosen = market === 'auto' ? (keywordMarkets[0] ?? '1688') : market;
      const source = await fetchSource(plan(chosen, kind), needle, fingerprint, scope);
      return structuredClone({ kind, sources: [source] });
    }
    const jobs = (market === 'auto' ? markets : [market]).map((m) =>
      kind === 'photo' && authorizedPhotos && !authorizedPhotos.includes(m)
        ? empty(m, 'photo-off')
        : plan(m, kind),
    );
    if (apifyOnly) {
      if (kind === 'link' && market === 'chinagoods' && approved.has(market)) {
        // Only resolve an exact ID from this guest's recent, verified results.
        const hit = cache.get(digest(JSON.stringify([scope, market, 'link', digest(needle)])));
        if (hit?.until > Date.now())
          return { kind, sources: [structuredClone({ ...hit.source, cached: true })] };
        return { kind, sources: [empty(market, 'manual-review')] };
      }
      if (!jobs.some((j) => !j.state)) return { kind, sources: jobs };
      if (jobs.some(job => job.provider === 'apify') && !(await ready()))
        return { kind, sources: jobs.map((j) => (j.state ? j : empty(j.market, 'allowance-stop'))) };
    }
    const fingerprint = digest(bytes ?? needle);
    let picture = null;
    try {
      if (kind === 'photo' && jobs.some((j) => !j.state)) {
        picture = await photos.publish(bytes);
        if (!picture) return { kind, sources: jobs.map((j) => (j.state ? j : empty(j.market, 'busy'))) };
      }
      const execute = (job) => fetchSource(job, picture?.url ?? needle, fingerprint, scope);
      const sources = [];
      // One source per worker at a time. Keep source order stable in the response.
      if (apifyOnly) {
        const work = jobs
          .map((job, index) => ({ job, index }))
          .filter(({ job, index }) => {
            if (!job.state) return true;
            sources[index] = job;
            return false;
          });
        const deadline = Date.now() + 41000;
        const worker = async () => {
          while (work.length) {
            const { job, index } = work.shift();
            sources[index] = Date.now() > deadline ? empty(job.market, 'busy') : await execute(job);
          }
        };
        await Promise.all([worker(), worker()]);
        for (const src of sources)
          if (src.market === 'chinagoods' && src.state === 'results' && !src.cached) {
            for (const item of src.items) {
              const id = digest(JSON.stringify([scope, src.market, 'link', digest(item.id)]));
              if (cache.size >= 256) cache.delete(cache.keys().next().value);
              cache.set(id, { source: { ...src, items: [item] }, until: Date.now() + 120000 });
            }
          }
      } else sources.push(...(await Promise.all(jobs.map(execute))));
      return structuredClone({ kind, sources });
    } finally {
      picture?.release();
    }
  }
  const availability = () =>
    markets.map((market) => ({
      market,
      ...Object.fromEntries(
        ['text', 'link', 'photo'].map((kind) => {
          const p = plan(market, kind);
          if (p.state) return [kind, p.state];
          const budget = budgetFor(db, p.provider);
          return [
            kind,
            budget?.expires_at > Date.now() + 120000 && budget.granted - budget.reserved >= p.ceiling
              ? 'configured'
              : 'allowance-stop',
          ];
        }),
      ),
    }));
  return {
    search,
    availability,
    async photoMarketsReady() {
      const configured = availability()
        .filter((x) => x.photo === 'configured')
        .map((x) => x.market);
      return configured.length && (await ready()) ? configured : [];
    },
  };
}
