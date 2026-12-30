import { createClient } from "jsr:@supabase/supabase-js@2";
import { cleanJpeg } from "./clean-jpeg.mjs";
import { photoStore, withPrivatePhoto } from "./private-photos.mjs";
function dbClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
async function key() {
  const { data, error } = await dbClient().rpc(
    "marketplace_worker_credential",
    { p_provider: "apify" },
  );
  if (error || typeof data !== "string" || !data) throw Error("vault");
  return data;
}
async function read(url: string, headers: Record<string, string>) {
  const res = await fetch(url, {
    method: "GET",
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
  });
  return res.ok ? await res.json() : null;
}
async function apifyBalance(secret: string) {
  const h = { Authorization: "Bearer " + secret };
  const [user, limits] = await Promise.all(
    ["", "/limits"].map((s) =>
      read("https://api.apify.com/v2/users/me" + s, h),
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
async function lookup(j: ActorJob, secret: string, seconds = 90) {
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
      signal: AbortSignal.timeout((seconds + 4) * 1000),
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
async function meter(action: "read" | "reserve", units = 0) {
  const { data, error } = await dbClient().rpc("marketplace_pilot_meter", {
    p_action: action,
    p_units: units,
  });
  if (error || !data || !Number.isSafeInteger(data.remaining))
    throw Error("budget");
  return data;
}
const supported = ["1688", "alibaba", "chinagoods"];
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
    const title =
      cleanTitle(r.titleEn) ||
      cleanTitle(r.title) ||
      cleanTitle(r.productName) ||
      cleanTitle(r.titleZh);
    if (
      !/^[1-9]\d{4,31}$/.test(id) ||
      !title ||
      (expected && id !== expected) ||
      result.some((x) => x.id === id)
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
    result.push({
      market,
      id,
      title,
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
async function photoAvailability() {
  const budget = await meter("read");
  const markets = supported.filter((m) =>
    budget.remaining >= totalUnits(job(m, "photo", ""))
  );
  if (!markets.length || budget.decision === "stopped" ||
      !(await apifyBalance(await key())).allowed)
    return { error: "allowance-stop" };
  await photoStore(dbClient().storage);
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
        const term = q.toLowerCase();
        if (["shoes", "kabo", "bags", "boorsooyin"].includes(term)) {
          q = term === "kabo" ? "shoes" : term === "boorsooyin" ? "bags" : term;
          cacheKey = market + ":" + q;
        }
      }
    }
  }

  const { data: gate, error } = await dbClient().rpc("marketplace_customer_admit", {
    p_client: await networkKey(req), p_action: action, p_cache_key: cacheKey,
  });
  if (error || !gate) throw Error("admission");
  if (gate.allowed !== true) return { error: "wait" };
  if (check) return await photoAvailability();
  if (cacheKey && gate.hit?.items?.length && typeof gate.hit.fetchedAt === "string") {
    if ((await meter("read")).decision === "stopped") return { error: "stopped" };
    return { ok: true, items: gate.hit.items, cached: true, fetchedAt: gate.hit.fetchedAt };
  }
  const pixels = upload ? cleanJpeg(body.photo) : null;
  if (upload && !pixels) return { error: "invalid_photo" };
  const j = job(market, kind, q);
  const secret = await key();
  const a = await apifyBalance(secret);
  if (!a.allowed) return { error: "allowance-stop" };
  const files = pixels ? await photoStore(dbClient().storage) : null;
  const b = await meter("reserve", totalUnits(j));
  if (b.decision !== "reserved") return { error: b.decision };
  let res = pixels && files
    ? await withPrivatePhoto(files, pixels, new URL(Deno.env.get("SUPABASE_URL")!).origin,
      (signed: string) => lookup({ ...j, i: { ...j.i, imageUrls: [signed] } }, secret, 75))
    : await lookup(j, secret, j.backup ? 35 : 90);
  let items = normalize(res.rows, market, kind, id);
  // A successful Apify run can contain an error record and no products.
  // Never fan out after account limits, invalid requests or authorization errors.
  if (
    j.backup &&
    !items.length &&
    (res.status === 0 ||
      res.status >= 500 ||
      [200, 201, 408].includes(res.status))
  ) {
    if (!(await apifyBalance(secret)).allowed)
      return { error: "allowance-stop" };
    if ((await meter("read")).decision === "stopped")
      return { error: "stopped" };
    res = await lookup(j.backup, secret, 35);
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
  if (cacheKey && items.length) {
    // The cache is optional. A write failure must not cause a second supplier request.
    try {
      await dbClient().rpc("marketplace_customer_store", { p_cache_key: cacheKey, p_items: items });
    } catch { /* provide the current response without caching */ }
  }
  return { ok: true, items, cached: false, fetchedAt: new Date().toISOString() };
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
    return reply(origin, result, "error" in result && result.error === "wait" ? 429 : 200);
  } catch {
    return reply(origin, { error: "service_unavailable" }, 503);
  }
});
