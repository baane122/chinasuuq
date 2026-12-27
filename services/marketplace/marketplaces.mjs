import { createHash } from 'node:crypto';
import { markets, parseMarketplaceInput } from './marketplace-input.mjs';
import { lookupApish } from './apish.mjs';
import { planApify, lookupApify } from './apify.mjs';
import { mobilePlan, freeAccount, lookupMobile } from './mobile-apify.mjs';
import { reserve, stopProvider } from './storage.mjs';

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
  // Never reuse a previous customer's result. Limit free-plan concurrency across sessions.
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
    const actor = apifyOnly ? mobilePlan(market, kind) : planApify(market, kind, limit);
    if (apifyOnly && !actor) return empty(market, 'source-off');
    const provider = actor ? 'apify' : 'apish';
    const secret = actor ? apifyToken : apishKey;
    if (!secret?.trim()) return empty(market, 'source-off');
    if (kind === 'photo' && (!photoAllowed.has(market) || !photos)) return empty(market, 'photo-off');
    return { market, kind, provider, secret, ceiling: actor?.ceiling ?? 1 };
  }
  async function retrieve(job, needle) {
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
        const budget = db.prepare('SELECT * FROM budgets WHERE provider=?').get(provider);
        return budget?.expires_at > Date.now() + 120000 && budget.granted > budget.reserved;
      };
      const lookup = apifyOnly ? lookupMobile : provider === 'apify' ? lookupApify : lookupApish;
      const result = await lookup({ ...job, fetcher, limit, needle, canRetry });
      const items = result.items.map((row) => ({
        ...row,
        market,
        image: showImages.has(market) ? row.image : null,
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

  async function fetchSource(job, needle, fingerprint, scope) {
    if (job.state) return job;
    const key = digest(JSON.stringify([scope, job.market, job.kind, fingerprint]));
    const cached = cache.get(key);
    if (cached?.until > Date.now()) return { ...cached.source, cached: true };
    if (flights.has(key)) return flights.get(key);
    if (flights.size >= 16) return empty(job.market, 'busy');
    const task = retrieve(job, needle)
      .then((source) => {
        // Short, guest-scoped cache. Store neither a photograph nor its URL.
        const ttl = source.state === 'results' ? 120000 : source.state === 'no-match' ? 15000 : 0;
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
      if (!(await ready()))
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
          const budget = db.prepare('SELECT * FROM budgets WHERE provider=?').get(p.provider);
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
