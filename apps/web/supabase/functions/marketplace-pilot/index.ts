import { createClient } from "jsr:@supabase/supabase-js@2";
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
function job(m: string, kind: string, q: string) {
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
  if (m === "1688")
    return {
      a: "blueskyscraper~1688-scraper",
      v: "0.1.188",
      cap: link ? 0.01 : 0.004,
      i: link
        ? {
            mode: "details",
            productUrls: ["https://detail.1688.com/offer/" + q + ".html"],
            keywords: [],
            maxResultsPerInput: 1,
          }
        : { mode: "products", keywords: [q], maxResultsPerInput: n },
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
async function lookup(j: ReturnType<typeof job>, secret: string) {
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
    timeout: "90",
    forcePermissionLevel: "LIMITED_PERMISSIONS",
  }).toString();
  try {
    const r = await fetch(u, {
      method: "POST",
      redirect: "error",
      headers: h,
      body: JSON.stringify(j.i),
      signal: AbortSignal.timeout(94000),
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
            allowed &&
            b.remaining >= Math.round(job(market, kind, "").cap * 1e6)
              ? "configured"
              : "allowance-stop",
          ];
        }),
      ),
    })),
  };
}
function normalize(
  rows: any[],
  market: string,
  kind: string,
  expected: string | null,
) {
  const result = [];
  const clean = (s: unknown) =>
    typeof s === "string"
      ? s
          .replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g, " ")
          .trim()
          .slice(0, 160)
      : "";
  for (const r of rows) {
    if (
      !r ||
      r.isAd ||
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
    if (sourceUrl != null && (!parsed?.productId || parsed.market !== market))
      continue;
    // TubeText supplies the Alibaba ID in the listing URL. Never use an arbitrary provider URL.
    const raw = r.productId ?? r.offerId ?? parsed?.productId;
    if (typeof raw !== "string" && !Number.isSafeInteger(raw)) continue;
    const id = String(raw);
    const title =
      clean(r.titleEn) ||
      clean(r.title) ||
      clean(r.productName) ||
      clean(r.titleZh);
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
async function run(body: any) {
  const { action, market, kind } = body;
  if (action === "read" || action === "stop") {
    if (action === "stop" && body.provider !== "apify")
      return { error: "invalid_input" };
    const b = await meter(action);
    return settings(await accounts(), b);
  }
  if (
    action !== "search" ||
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
  const j = job(market, kind, q);
  const secret = await key("apify");
  const a = await apifyBalance(secret);
  if (!a.allowed) return { error: "allowance-stop" };
  const b = await meter("reserve", Math.round(j.cap * 1e6));
  if (b.decision !== "reserved") return { error: b.decision };
  const started = Date.now();
  const res = await lookup(j, secret);
  if (res.status !== 201 && res.status !== 200)
    return {
      error:
        res.status === 402 || res.status === 429
          ? "provider_limit"
          : "provider_unavailable",
    };
  const items = normalize(res.rows, market, kind, id);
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
    if (Number(req.headers.get("content-length")) > 4096)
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
      if (length > 4096) {
        await stream.cancel();
        return reply(origin, { error: "invalid_input" }, 413);
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    const body = JSON.parse(raw + decoder.decode());
    if (!body || Array.isArray(body) || typeof body !== "object")
      return reply(origin, { error: "invalid_input" }, 400);
    return reply(origin, await run(body));
  } catch {
    return reply(origin, { error: "service_unavailable" }, 503);
  }
});
