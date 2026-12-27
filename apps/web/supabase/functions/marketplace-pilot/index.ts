import { createClient } from "jsr:@supabase/supabase-js@2";
import { cleanJpeg } from "./clean-jpeg.mjs";
import { photoStore, withPrivatePhoto } from "./staff-photos.mjs";
function dbClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
async function key(p: string) {
  const { data, error } = await dbClient().rpc(
    "marketplace_worker_credential",
    { p_provider: p },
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
  const free = plan?.id === "FREE" || plan?.name === "Free";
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
async function accounts() {
  const [apish, apify] = await Promise.all([
    key("apish")
      .then((secret) =>
        read("https://api.api.sh/v1/account", { "x-api-key": secret }),
      )
      .then((b) => ({
        free: Number.isSafeInteger(b?.credits?.free) ? b.credits.free : null,
      }))
      .catch(() => ({ free: null })),
    key("apify")
      .then(apifyBalance)
      .catch(() => ({
        allowed: false,
        free: false,
        used: null,
        max: null,
        until: null,
      })),
  ]);
  return { apish, apify };
}
const photo =
  "https://ae-pic-a1.aliexpress-media.com/kf/S839cc59057084e4a954fd1ed6f26d014T.jpg";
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
    const x = { imageUrls: [photo], maxResultsPerImage: 5 };
    if (m === "1688")
      return {
        a: "topapi~1688-image-search-scraper",
        v: "0.1.18",
        cap: 0.002,
        i: {
          ...x,
          maxItems: 5,
          maxImages: 1,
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
import { credentialAccess } from "../_shared/ai-credentials-access.ts";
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
async function meter(action: string, units = 0) {
  const { data, error } = await dbClient().rpc("marketplace_pilot_meter", {
    p_action: action,
    p_units: units,
  });
  if (error || !data || !Number.isSafeInteger(data.remaining))
    throw Error("budget");
  return data;
}
const supported = ["1688", "alibaba", "chinagoods"];
function settings(a: any, b: any) {
  const allowed = a.apify.allowed && b.decision !== "stopped";
  const features = ["text", "photo", "link"];
  return {
    ok: true,
    accounts: a,
    budgets: [
      {
        provider: "apify",
        granted: b.granted,
        reserved: b.reserved,
        remaining: b.remaining,
        expiresAt: b.expiresAt,
      },
    ],
    availability: [...supported, "yiwugo"].map((market) => ({
      market,
      ...Object.fromEntries(
        features.map((kind) => {
          if (
            !supported.includes(market) ||
            (market === "chinagoods" && kind === "link")
          )
            return [kind, "source-off"];
          return [
            kind,
            allowed && b.remaining >= totalUnits(job(market, kind, ""))
              ? "configured"
              : "allowance-stop",
          ];
        }),
      ),
    })),
  };
}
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
      !(await apifyBalance(await key("apify"))).allowed)
    return { error: "allowance-stop" };
  await photoStore(dbClient().storage);
  return { ok: true, markets };
}

async function run(body: any) {
  const { action, market } = body;
  if (action === "photo-markets") {
    if (Object.keys(body).length !== 1) return { error: "invalid_input" };
    return await photoAvailability();
  }
  // The old photo demo accepts only its fixed example. The separate native
  // flow needs specific consent and accepts no caller-controlled URLs.
  const upload = action === "search-photo";
  const kind = upload ? "photo" : body.kind;
  if (upload && (body.consent !== true || !supported.includes(market) ||
      typeof body.photo !== "string" || Object.keys(body).length !== 4))
    return { error: "invalid_photo" };
  if (!upload && ("photo" in body || "consent" in body)) return { error: "invalid_input" };
  if (action === "read" || action === "stop") {
    if (action === "stop" && body.provider !== "apify")
      return { error: "invalid_input" };
    const b = await meter(action);
    return settings(await accounts(), b);
  }
  if (
    (!upload && action !== "search") ||
    !supported.includes(market) ||
    !["text", "link", "photo"].includes(kind) ||
    (market === "chinagoods" && kind === "link")
  )
    return { error: "invalid_input" };
  let q = typeof body.query === "string" ? body.query.trim() : "";
  let id: string | null = null;
  if (kind === "link") {
    const p = parseProductLink(q);
    if (!p?.productId || p.market !== market) return { error: "invalid_link" };
    id = p.productId;
    q =
      market === "alibaba"
        ? "https://www.alibaba.com/product-detail/p_" + id + ".html"
        : String(id);
  } else if (kind === "text") {
    if (!q || q.length > 90 || !/^([\p{L}\p{N} ,&'()+-])+$/u.test(q))
      return { error: "invalid_keyword" };
  } else if (q) return { error: "demo_only" };
  const pixels = upload ? cleanJpeg(body.photo) : null;
  if (upload && !pixels) return { error: "invalid_photo" };
  const j = job(market, kind, q);
  const secret = await key("apify");
  const a = await apifyBalance(secret);
  if (!a.allowed) return { error: "allowance-stop" };
  const files = pixels ? await photoStore(dbClient().storage) : null;
  const b = await meter("reserve", totalUnits(j));
  if (b.decision !== "reserved") return { error: b.decision };
  const started = Date.now();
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
  return {
    ok: true,
    items,
    elapsed: Date.now() - started,
    remaining: b.remaining,
  };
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
    const access = await credentialAccess(req);
    if (!access.ok || !access.canManage)
      return reply(
        origin,
        { error: "permission_denied" },
        access.ok ? 403 : access.status,
      );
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
    return reply(origin, await run(body));
  } catch {
    return reply(origin, { error: "service_unavailable" }, 503);
  }
});
