import { createClient } from "jsr:@supabase/supabase-js@2";
import { englishListings } from "./english-title.mjs";
import { cleanJpeg } from "./clean-jpeg.mjs";
import { photoStore, withPrivatePhoto } from "./private-photos.mjs";
function dbClient(signal?: AbortSignal) {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => fetch(input, {
          ...init,
          signal: AbortSignal.any([
            AbortSignal.timeout(5000),
            ...(signal ? [signal] : []),
            ...(init?.signal ? [init.signal] : []),
          ]),
        }),
      },
    },
  );
}
async function key(signal: AbortSignal) {
  const { data, error } = await dbClient(signal).rpc(
    "marketplace_worker_credential",
    { p_provider: "apify" },
  );
  if (error || typeof data !== "string" || !data) throw Error("vault");
  return data;
}
async function read(url: string, headers: Record<string, string>, signal: AbortSignal) {
  const res = await fetch(url, {
    method: "GET",
    headers,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    cache: "no-store",
  });
  return res.ok ? await res.json() : null;
}
async function apifyBalance(secret: string, signal: AbortSignal) {
  const h = { Authorization: "Bearer " + secret };
  const [user, limits] = await Promise.all(
    ["", "/limits"].map((s) =>
      read("https://api.apify.com/v2/users/me" + s, h, signal),
    ),
  );
  const plan = user?.data?.plan,
    d = limits?.data,
    max = d?.limits?.maxMonthlyUsageUsd,
    used = d?.current?.monthlyUsageUsd;
  const end = Date.parse(d?.monthlyUsageCycle?.endAt);
  const free = plan?.id == null ? plan?.name === "Free" : String(plan.id).toUpperCase() === "FREE";
  const valid =
    typeof max === "number" &&
    Number.isFinite(max) &&
    typeof used === "number" &&
    Number.isFinite(used) &&
    Number.isFinite(end);
  return {
    free,
    used: valid ? used : null,
    max: valid ? max : null,
    until: valid ? end : null,
    allowed:
      valid &&
      free &&
      max > 0 &&
      max <= 5 &&
      used >= 0 &&
      used + 0.25 < max &&
      end > Date.now() + 120000,
  };
}
type ActorJob = {
  a: string;
  v: string;
  cap: number;
  i: Record<string, unknown>;
  backup?: ActorJob;
};

function job(m: string, kind: string, q: string): ActorJob {
  const link = kind === "link",
    n = link ? 1 : 3;
  if (kind === "photo") {
    const x = { maxResultsPerImage: 5 };
    if (m === "1688")
      return {
        a: "topapi~1688-image-search-scraper",
        v: "0.1.18",
        cap: 0.002,
        i: {
          ...x,
          maxItems: 5,
          maxImages: 1,
          sortBy: "relevance",
          minSimilarity: 0.2,
          includeDetails: false,
          excludeAds: true,
          onePerSupplier: true,
        },
      };
    if (m === "alibaba")
      return {
        a: "tubetext~alibaba-yiwu-image-search",
        v: "1.0.30",
        cap: 0.012,
        i: { ...x, sources: ["alibaba"], language: "en" },
      };
    if (m === "chinagoods")
      return {
        a: "piotrv1001~chinagoods-image-search-scraper",
        v: "0.0.4",
        cap: 0.022,
        i: { ...x, sort: "best_match" },
      };
  }
  if (m === "1688" && kind === "text")
    return {
      a: "scrapewise~alibaba-1688-scraper",
      v: "0.1.60",
      cap: 0.003,
      i: {
        keywords: [q],
        maxItems: 3,
        maxItemsPerKeyword: 3,
        includeDetails: false,
        excludeAds: true,
      },
      backup: {
        a: "s_actors~1688-scraper",
        v: "0.1.10",
        cap: 0.001,
        i: { searchQueries: [q], maxItems: 2, includeDetails: false },
      },
    };
  if (m === "1688")
    return {
      a: "blueskyscraper~1688-scraper",
      v: "0.1.188",
      cap: 0.01,
      i: {
        mode: "details",
        productUrls: ["https://detail.1688.com/offer/" + q + ".html"],
        keywords: [],
        maxResultsPerInput: 1,
      },
    };
  if (m === "alibaba")
    return {
      a: "axlymxp~alibaba-product-scraper",
      v: "1.0.2",
      cap: 0.014,
      i: {
        mode: "products",
        searchQueries: link ? [] : [q],
        startUrls: link ? [{ url: q }] : [],
        maxItemsPerQuery: n,
        maxItems: n,
        includeDetails: link,
      },
    };
  if (m === "chinagoods")
    return {
      a: "getascraper~chinagoods-booth-monitor",
      v: "0.1.7",
      cap: 0.004,
      i: {
        searchKeywords: link ? [] : [q],
        startUrls: link
          ? [{ url: "https://www.chinagoods.com/product/" + q }]
          : [],
        onlyChanged: false,
        includeProductImages: true,
        maxItems: n,
      },
    };
  throw Error("inactive");
}
// Reserve both attempts up front. A partial success never triggers another call.
function totalUnits(j: ActorJob) {
  return Math.round(j.cap * 1e6) + Math.round((j.backup?.cap ?? 0) * 1e6);
}
type SearchWindow = { end: number; signal: AbortSignal };
// Leave one second for the provider to finish sending its response. All
// attempts for one shopper action must fit in the same window.
function secondsLeft(window: SearchWindow) {
  return Math.floor((window.end - Date.now()) / 1000) - 1;
}
async function lookup(j: ActorJob, secret: string, window: SearchWindow) {
  const seconds = secondsLeft(window);
  if (window.signal.aborted || seconds < 1) return { status: 0, rows: [] };
  const h = {
    Authorization: "Bearer " + secret,
    "content-type": "application/json",
  };
  const u = new URL(
    "https://api.apify.com/v2/actors/" + j.a + "/run-sync-get-dataset-items",
  );
  u.search = new URLSearchParams({
    build: j.v,
    maxTotalChargeUsd: j.cap.toFixed(6),
    restartOnError: "false",
    limit: "5",
    clean: "true",
    timeout: String(seconds),
    forcePermissionLevel: "LIMITED_PERMISSIONS",
  }).toString();
  try {
    const r = await fetch(u, {
      method: "POST",
      redirect: "error",
      headers: h,
      body: JSON.stringify(j.i),
      signal: window.signal,
    });
    const b = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(b))
      return {
        status: r.status,
        reason: String(b?.error?.type || "unexpected_response").slice(0, 60),
        rows: [],
      };
    return { status: r.status, rows: b };
  } catch {
    return { status: 0, rows: [] };
  }
}
import { parseProductLink } from "./product-link.mjs";
const origins = new Set(["https://chinasuuq.com", "https://www.chinasuuq.com"]);
function reply(origin: string, data: unknown, status = 200) {
  const headers: Record<string, string> = {
    "cache-control": "private, no-store",
    vary: "Origin",
    "Content-Type": "application/json",
  };
  if (origins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] =
      "apikey, authorization, content-type, x-client-info";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers,
  });
}
async function meter(action: "read" | "reserve", signal: AbortSignal, units = 0) {
  const { data, error } = await dbClient(signal).rpc("marketplace_pilot_meter", {
    p_action: action,
    p_units: units,
  });
  if (error || !data || !Number.isSafeInteger(data.remaining))
    throw Error("budget");
  return data;
}
const supported = ["1688", "alibaba", "chinagoods"];
// Only public, fixed catalogue terms can share supplier results. Their exact
// values are also checked by the database. No substring or fuzzy matching.
const publicTerms = new Set([
  "bags", "shoes", "sneakers", "sandals", "handbags", "backpacks",
  "headphones", "wireless earbuds", "phones", "phone cases", "watches",
  "dresses", "abayas", "t shirts", "shirts", "jeans", "laptops", "toys",
  "sunglasses", "cookware", "water pumps", "solar panels",
]);
const aliases = new Map([
  ["kabo", "shoes"], ["shoe", "shoes"], ["boorsooyin", "bags"], ["bag", "bags"],
]);
// The providers sometimes return highlighted HTML and escaped product names.
// Keep display text only, with no links, phone numbers or contact fields.
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  times: "×",
  reg: "®",
  trade: "™",
  copy: "©",
  commat: "@",
};
function cleanTitle(value: unknown) {
  if (typeof value !== "string") return "";
  let text = value.slice(0, 2048);
  for (let i = 0; i < 2; i++) {
    text = text.replace(
      /&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,10});/gi,
      (raw, code: string) => {
        const key = code.toLowerCase();
        if (key[0] !== "#") return entities[key] ?? raw;
        const n =
          key[1] === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
          ? String.fromCodePoint(n)
          : " ";
      },
    );
  }
  return text
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/[\x00-\x1f\x7f<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/(?:https?:\/\/|www\.|wa\.me\/|t\.me\/)\S+|\S*@\S+/gi, " ")
    .replace(
      /(?:\b(?:whatsapp|wechat|telegram|e-?mail)\b|\b(?:tel|phone)\b(?=\s*[:：+\d])|微信|电话)\s*[:：]?\s*\S+.*$/gi,
      "",
    )
    .replace(/\+?(?:\d[\s().-]*){7,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}
function thumbnail(market: string, row: any): string | null {
  const domain =
    market === "chinagoods"
      ? ".chinagoods.com"
      : market === "1688" || market === "alibaba"
        ? ".alicdn.com"
        : null;
  if (!domain) return null;
  for (const value of [row.imageUrl, row.image, row.images?.[0]]) {
    // Check the raw authority too, since URL normalizes explicit port 443 away.
    if (
      typeof value !== "string" ||
      value.length > 2048 ||
      !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]+\//i.test(
        value,
      ) ||
      /[\s\\\x00-\x1f\x7f]/.test(value)
    )
      continue;
    try {
      const u = new URL(value);
      if (u.hostname.endsWith(domain) && u.pathname.length > 1)
        return u.origin + u.pathname;
    } catch {
      /* Try the next provider field. */
    }
  }
  return null;
}
function minimumOrder(value: unknown): string | number | null {
  if (typeof value === "number")
    return Number.isSafeInteger(value) && value > 0 && value <= 999999
      ? value
      : null;
  if (typeof value !== "string" || value.length > 32) return null;
  const text = value.trim();
  return /^[1-9]\d{0,5}(?:\s*(?:pcs?|pieces?|units?|sets?|pairs?|bags?|boxes|box|lots?|packs?|kg|meters?|m|个|件|套|双))?$/i.test(
    text,
  )
    ? text
    : null;
}
function normalize(
  rows: any[],
  market: string,
  kind: string,
  expected: string | null,
) {
  const result = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (
      !r ||
      r.isAd ||
      r.error ||
      r.errorCode ||
      r.type === "error" ||
      r.sponsored ||
      r.matchConfidence === "low" ||
      (r.source &&
        kind === "photo" &&
        market === "alibaba" &&
        r.source !== "alibaba")
    )
      continue;
    if (
      ["weak_match", "no_match", "no_matches", "error", "failed"].includes(
        r.status,
      )
    )
      continue;
    const sourceUrl = r.url ?? r.detailUrl ?? r.productUrl ?? r.offerUrl;
    const parsed = parseProductLink(sourceUrl);
    if (
      market === "1688" &&
      kind === "text" &&
      (!parsed || (!r.offerId && !r.productId))
    )
      continue;
    if (sourceUrl != null && (!parsed?.productId || parsed.market !== market))
      continue;
    // TubeText supplies the Alibaba ID in the listing URL. Never use an arbitrary provider URL.
    const raw = r.productId ?? r.offerId ?? parsed?.productId;
    if (typeof raw !== "string" && !Number.isSafeInteger(raw)) continue;
    const id = String(raw);
    const rawTitle = cleanTitle(r.titleZh) || cleanTitle(r.title) || cleanTitle(r.productName);
    const candidates = [r.titleEn, r.titleEnglish, r.englishTitle, r.productNameEn, r.title, r.productName].map(cleanTitle);
    const title = candidates.find(t => /[a-z]/i.test(t) && !/[\u3400-\u9fff]/u.test(t))
      || rawTitle || candidates.find(Boolean);
    if (
      !/^[1-9]\d{4,31}$/.test(id) ||
      !title ||
      (expected && id !== expected) ||
      seen.has(id)
    )
      continue;
    if (parsed && parsed.productId !== id) continue;
    const url =
      parsed?.url ??
      (market === "chinagoods"
        ? "https://en.chinagoods.com/product/" + id
        : market === "1688"
          ? "https://detail.1688.com/offer/" + id + ".html"
          : null);
    if (!url) continue;
    const currency = market === "alibaba" ? "USD" : "CNY";
    const amount = r.priceNegotiable
      ? null
      : market === "alibaba"
        ? (r.priceMin ?? r.price)
        : market === "1688"
          ? (r.priceCny ?? r.priceCNY ?? r.priceMin ?? r.price)
          : kind === "photo"
            ? r.price
            : null;
    const known =
      currency === "USD"
        ? ["USD", "$", "US$"].includes(r.currency)
        : r.currency === "CNY";
    seen.add(id);
    result.push({
      market,
      id,
      title,
      ...(rawTitle && rawTitle !== title ? { originalTitle: rawTitle } : {}),
      url,
      image: thumbnail(market, r),
      minimum: minimumOrder(
        r.minOrderQuantity ??
          r.minimumOrderQuantity ??
          r.minOrder ??
          r.moq ??
          r.moqText,
      ),
      seller: null,
      currency,
      indicativeFrom:
        known &&
        typeof amount === "number" &&
        Number.isFinite(amount) &&
        amount > 0
          ? amount
          : null,
    });
  }
  return result.slice(0, kind === "link" ? 1 : kind === "photo" ? 5 : 3);
}
async function photoAvailability(remaining: number, signal: AbortSignal) {
  const markets = supported.filter((m) =>
    remaining >= totalUnits(job(m, "photo", ""))
  );
  if (!markets.length) return { error: "allowance-stop" };
  // Checks are independent. No customer image has been uploaded here.
  const [balance] = await Promise.all([
    key(signal).then(secret => apifyBalance(secret, signal)),
    photoStore(dbClient(signal).storage),
  ]);
  if (!balance.allowed) return { error: "allowance-stop" };
  return { ok: true, markets };
}

// Use a rotating, server-keyed network identifier only for abuse control.
// Neither the address nor a user login is stored in the search database.
async function networkKey(req: Request): Promise<string> {
  const ip = req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const enc = new TextEncoder();
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw Error("missing_private_key");
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const date = new Date().toISOString().slice(0, 10);
  const bytes = await crypto.subtle.sign("HMAC", key, enc.encode("search/v1/" + date + "/" + ip.slice(0, 80)));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("");
}

// Coalesce only requests for the same allowlisted market + keyword in this
// worker. Every caller still passes admission. The database remains authoritative
// for all workers, including reservations, cooldown, expiry and the stop switch.
const pending = new Map<string, ReturnType<typeof liveSearch>>();
async function run(body: any, req: Request) {
  const { action, market } = body;
  const check = action === "photo-markets";
  const upload = action === "search-photo";
  const kind = upload ? "photo" : body.kind;
  const fields = Object.keys(body).length;
  let q = "";
  let id: string | null = null;
  let cacheKey: string | null = null;
  if (check) {
    if (fields !== 1) return { error: "invalid_input" };
  } else {
    if (!supported.includes(market)) return { error: "invalid_input" };
    if (upload) {
      if (fields !== 4 || body.consent !== true || typeof body.photo !== "string")
        return { error: "invalid_photo" };
    } else {
      if (action !== "search" || fields !== 4 || typeof body.query !== "string" ||
          (kind !== "text" && kind !== "link")) return { error: "invalid_input" };
      q = body.query.trim();
      if (kind === "link") {
        if (market === "chinagoods" || q.length > 2048) return { error: "invalid_link" };
        const p = parseProductLink(q);
        if (!p?.productId || p.market !== market) return { error: "invalid_link" };
        id = p.productId;
        q = market === "alibaba"
          ? "https://www.alibaba.com/product-detail/p_" + id + ".html" : String(id);
      } else {
        if (!q || q.length > 90 || !/^[\p{L}\p{N} ,&'()+-]+$/u.test(q))
          return { error: "invalid_keyword" };
        // Share only normalized public catalogue terms, never a photo or an arbitrary query.
        const term = q.toLowerCase().replace(/ +/g, " ");
        const canonical = aliases.get(term) ?? term;
        if (publicTerms.has(canonical)) {
          q = canonical;
          cacheKey = market + ":" + q;
        }
      }
    }
  }

  const ms = check ? 8500 : upload ? 32000 : kind === "link" ? 20000 : 17000;
  const window = {
    end: Date.now() + ms,
    signal: AbortSignal.any([req.signal, AbortSignal.timeout(ms)]),
  };
  const { signal } = window;
  const client = await networkKey(req);
  const admit = () => dbClient(signal).rpc("marketplace_customer_admit", {
    p_client: client, p_action: action, p_cache_key: cacheKey,
  });
  let { data: gate, error } = await admit();
  // During rollout the previous database only accepts bags and shoes. Only
  // retry that exact validation rejection, never a rate denial or network error.
  if (cacheKey && q !== "bags" && q !== "shoes" && error?.message === "invalid customer search") {
    cacheKey = null;
    ({ data: gate, error } = await admit());
  }
  if (error || !gate) throw Error("admission");
  if (gate.allowed !== true) return { error: "wait" };
  // Reading the stop flag and budget in admission saves a round trip. Support
  // the previous RPC response without losing the stop check on cached results.
  const budget = gate.decision === undefined ? await meter("read", signal) : gate;
  if (budget.decision === "stopped") return { error: "stopped" };
  if (!["read", "busy"].includes(budget.decision) || !Number.isSafeInteger(budget.remaining))
    throw Error("budget");
  if (check) return await photoAvailability(budget.remaining, signal);
  if (cacheKey && gate.hit?.items?.length && typeof gate.hit.fetchedAt === "string") {
    return { ok: true, items: gate.hit.items, cached: true, fetchedAt: gate.hit.fetchedAt };
  }
  const shared = cacheKey && pending.get(cacheKey);
  if (shared) return await shared;
  if (budget.decision === "busy") return { error: "busy" };
  const pixels = upload ? cleanJpeg(body.photo) : null;
  if (upload && !pixels) return { error: "invalid_photo" };
  const j = job(market, kind, q);
  if (budget.remaining < totalUnits(j)) return { error: "allowance-stop" };
  const work = liveSearch(market, kind, id, cacheKey, pixels, j, window);
  if (!cacheKey) return await work;
  pending.set(cacheKey, work);
  try {
    return await work;
  } finally {
    pending.delete(cacheKey);
  }
}

async function liveSearch(
  market: string, kind: string, id: string | null, cacheKey: string | null,
  pixels: Uint8Array | null, j: ActorJob, window: SearchWindow,
) {
  const { signal } = window;
  // Keep photo storage on an independent, bounded connection so the finally
  // cleanup can still delete the temporary object if the shopper cancels.
  const [[secret, a], files] = await Promise.all([
    key(signal).then(async secret => [secret, await apifyBalance(secret, signal)] as const),
    pixels ? photoStore(dbClient().storage) : null,
  ]);
  if (!a.allowed) return { error: "allowance-stop" };
  if (signal.aborted || secondsLeft(window) < 4) return { error: "provider_unavailable" };
  const b = await meter("reserve", signal, totalUnits(j));
  if (b.decision !== "reserved") return { error: b.decision };
  if (signal.aborted) return { error: "provider_unavailable" };
  let res = pixels && files
    ? await withPrivatePhoto(files, pixels, new URL(Deno.env.get("SUPABASE_URL")!).origin,
      (signed: string) => lookup({ ...j, i: { ...j.i, imageUrls: [signed] } }, secret, window))
    : await lookup(j, secret, window);
  let items = normalize(res.rows, market, kind, id);
  // Only a prompt, definitive failure or empty response may use the backup.
  // A timeout or dropped connection can leave a provider run in progress.
  if (
    j.backup && !items.length && !signal.aborted && secondsLeft(window) >= 8 &&
    [200, 201, 500, 502, 503].includes(res.status)
  ) {
    const [balance, budget] = await Promise.all([apifyBalance(secret, signal), meter("read", signal)]);
    if (!balance.allowed) return { error: "allowance-stop" };
    if (budget.decision !== "read") return { error: "stopped" };
    if (signal.aborted || secondsLeft(window) < 5) return { error: "provider_unavailable" };
    res = await lookup(j.backup, secret, window);
    items = normalize(res.rows, market, kind, id);
  }
  if (res.status !== 201 && res.status !== 200)
    return {
      error:
        res.status === 402 || res.status === 429
          ? "provider_limit"
          : "provider_unavailable",
    };

  if (!items.length && res.rows.length) return { error: "unverified_result" };
  const fetchedAt = new Date().toISOString();
  if (cacheKey && items.length) {
    // Store public results without making a shopper wait for a database write.
    // The cache is optional. A failure must not cause a second supplier request.
    const store = async () => {
      try {
        await dbClient(AbortSignal.timeout(2000)).rpc("marketplace_customer_store",
          { p_cache_key: cacheKey, p_items: items });
      } catch { /* Return verified results even if storage is unavailable. */ }
    };
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(task: Promise<void>): void } }).EdgeRuntime;
    if (runtime?.waitUntil) runtime.waitUntil(store());
    else await store();
  }
  return { ok: true, items, cached: false, fetchedAt };
}
// The platform verifies the JWT signature before the handler. Hosted functions
// can have a different anon token from the legacy one shipped in the app.
// Check the role and project of the verified token, never a user-supplied role.
function projectClient(req: Request): boolean {
  const auth = req.headers.get("authorization");
  const apiKey = req.headers.get("apikey");
  if (!auth?.startsWith("Bearer ") || !apiKey) return false;
  const token = auth.slice(7);
  if (token === Deno.env.get("SUPABASE_ANON_KEY") && token === apiKey) return true;
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1] || apiKey !== token) return false;
    const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return claims.role === "anon" && claims.ref === "athkmrvsaijwgsyvwrbp" && !claims.sub;
  } catch {
    return false;
  }
}
Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") || "";
  if (origin && !origins.has(origin))
    return reply(origin, { error: "origin" }, 403);
  if (req.method === "OPTIONS") return reply(origin, null, 204);
  if (
    req.method !== "POST" ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return reply(origin, { error: "invalid_input" }, 400);
  try {
    // verify_jwt stays enabled. This search-only endpoint uses the public
    // project key for all callers, with no dashboard or account operations.
    if (!projectClient(req)) return reply(origin, { error: "permission_denied" }, 401);
    // Bound allocation even when the HTTP client streams without a length.
    const limit = 1_400_000;
    if (Number(req.headers.get("content-length")) > limit)
      return reply(origin, { error: "invalid_input" }, 413);
    const stream = req.body?.getReader();
    if (!stream) return reply(origin, { error: "invalid_input" }, 400);
    const decoder = new TextDecoder();
    let raw = "",
      length = 0;
    while (true) {
      const chunk = await stream.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > limit) {
        await stream.cancel();
        return reply(origin, { error: "invalid_input" }, 413);
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    let body;
    try {
      body = JSON.parse(raw + decoder.decode());
    } catch {
      return reply(origin, { error: "invalid_input" }, length > 4096 ? 413 : 400);
    }
    if (length > 4096 && body?.action !== "search-photo")
      return reply(origin, { error: "invalid_input" }, 413);
    if (!body || Array.isArray(body) || typeof body !== "object")
      return reply(origin, { error: "invalid_input" }, 400);
    const result = await run(body, req);
    const response = "items" in result && Array.isArray(result.items)
      ? { ...result, items: englishListings(result.items) } : result;
    return reply(origin, response, "error" in result && result.error === "wait" ? 429 : 200);
  } catch {
    return reply(origin, { error: "service_unavailable" }, 503);
  }
});
