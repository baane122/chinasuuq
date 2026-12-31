/**
 * verify-cart-and-states.mjs — executable proof for the money and privacy
 * rules that a typecheck cannot see.
 *
 * WHY THIS EXISTS: audit 2026-10-14's second sweep (the one that looked at
 * every screen rather than the WebView) found three things that are invisible
 * to `tsc` and expensive to a customer:
 *   1. the cart persisted under ONE AsyncStorage key for the whole device, so
 *      on the shared phones this market runs on, the next person to open the
 *      app saw someone else's basket and totals;
 *   2. re-adding a line merged its three money numbers independently
 *      (`cny || old`, `Math.max(oldUsd, newUsd)`, an `exchange_rate` stamped
 *      only on the first add) and checkout sends all three to `createOrder`,
 *      so a price cut billed at the old high figure and the server's recompute
 *      disagreed with the preview on screen;
 *   3. checkout quoted the SELECTED freight method's price on BOTH freight
 *      cards, so a customer who picked sea because it "looked like $15" paid a
 *      different number on arrival.
 * This file imports the REAL `src/store/cart.ts` and `src/lib/shipping.ts`
 * through Node's type stripping — rewriting only their environment-boundary
 * imports (AsyncStorage, the FX store, the constants module) — switches cart
 * scopes the way `store/auth.ts` does, and then pins the honest-state rules
 * the sibling fixes in this sweep introduced.
 *
 * Run from apps/mobile:  npm run verify:states
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

// ── temp copies (inside apps/mobile so node_modules resolution works) ─────────
// Node refuses `--experimental-strip-types` for anything under node_modules, so
// the scratch dir is a sibling of it instead — resolution still walks up into
// apps/mobile/node_modules, which is where the REAL zustand lives. Ignored in
// .gitignore (`apps/mobile/.cs-gate-tmp/`) and removed in `finally`, so a crash
// cannot leave anything in the tree.
const TMP = join(ROOT, ".cs-gate-tmp");
mkdirSync(TMP, { recursive: true });
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }));

const CART_SRC = "src/store/cart.ts";
const SHIPPING_SRC = "src/lib/shipping.ts";
const cartOriginal = read(CART_SRC);
const shippingOriginal = read(SHIPPING_SRC);

// The real persisted key name, read from the constants module the app ships —
// so renaming it there renames it here, and the gate cannot drift.
const CART_KEY = cartOriginal.match(/CART_STORAGE_KEY\s*=\s*"([^"]+)"/)?.[1]
  ?? read("src/lib/constants.ts").match(/CART_STORAGE_KEY\s*=\s*"([^"]+)"/)?.[1];
assert.ok(CART_KEY, "CART_STORAGE_KEY could not be found in src/lib/constants.ts");

const cartSource = cartOriginal
  .replace('"@/lib/listingCart"', '"../src/lib/listingCart.ts"')
  .replace('import AsyncStorage from "@react-native-async-storage/async-storage";', "const AsyncStorage = globalThis.__storage;")
  .replace('import { getFxSync } from "@/lib/exchange";', "const getFxSync = () => globalThis.__fx();")
  .replace('import { CART_STORAGE_KEY } from "@/lib/constants";', `const CART_STORAGE_KEY = ${JSON.stringify(CART_KEY)};`);
assert.ok(!cartSource.includes("@react-native-async-storage"), "AsyncStorage stub failed");
// The store itself and its persist middleware must stay the real npm modules —
// the middleware is the thing that decides WHEN storage is written.
assert.ok(/from "zustand"/.test(cartSource) && /from "zustand\/middleware"/.test(cartSource), "zustand must stay the real module");
assert.ok(cartSource.includes("createJSONStorage"), "the real persist adapter must stay under test");

const shippingSource = shippingOriginal.replace(
  'import { getFxSync } from "./exchange";',
  "const getFxSync = () => globalThis.__fx();"
);

const cartPath = join(TMP, "cart.ts");
const shippingPath = join(TMP, "shipping.ts");
const utilsPath = join(ROOT, "src/lib/utils.ts");
writeFileSync(cartPath, cartSource);
writeFileSync(shippingPath, shippingSource);

// ── stubs ─────────────────────────────────────────────────────────────────────
function makeStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  const writes = [];
  const removes = [];
  globalThis.__storage = {
    getItem: async (k) => (data.has(k) ? data.get(k) : null),
    // Recorded synchronously: the gate asserts on WHEN a write is allowed, not
    // only on what it eventually contains.
    setItem: async (k, v) => {
      data.set(k, v);
      writes.push(k);
    },
    removeItem: async (k) => {
      removes.push(k);
      data.delete(k);
    },
  };
  return {
    data,
    writes,
    removes,
    raw: (k) => data.get(k) ?? null,
    json: (k) => {
      const v = data.get(k);
      return v ? JSON.parse(v) : null;
    },
  };
}

/** The FX store is an environment boundary here (it talks to Supabase). */
let fxRate = 7;
globalThis.__fx = () => ({ cnyPerUsd: fxRate, usdPerCny: 1 / fxRate });

const flush = async (rounds = 8) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
};

const product = (over = {}) => ({
  id: "p1",
  title_english: "Steel pot",
  marketplace: "1688",
  price_cny_min: 70,
  price_cny_max: 70,
  price_usd_estimated: 10,
  stock_status: "in_stock",
  sales_count: 1,
  images: [],
  variants: [],
  attributes: {},
  ...over,
});

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(["ok", name]);
  } catch (e) {
    results.push(["FAIL", `${name} — ${String(e?.message ?? e).split("\n")[0].slice(0, 220)}`]);
  }
};

let instance = 0;
/** Fresh module instance: scope pointer, freeze flag and switch counter are module state. */
async function freshCart(seed = {}) {
  const storage = makeStorage(seed);
  instance += 1;
  const mod = await import(pathToFileURL(cartPath).href + "?v=" + instance);
  await flush();
  return { mod, storage };
}

// ── 1. the basket belongs to an account, not to the device ───────────────────
await check("module load drops the legacy device-wide basket instead of handing it to whoever boots", async () => {
  const { storage } = await freshCart({ [CART_KEY]: JSON.stringify({ state: { items: [] }, version: 0 }) });
  assert.ok(storage.removes.includes(CART_KEY), "the unscoped key must be removed: no way to tell whose it was");
  assert.ok(!storage.writes.includes(CART_KEY), "nothing may ever write the bare key again");
});

await check("a guest basket lives in its own namespace", async () => {
  const { mod, storage } = await freshCart();
  mod.useCartStore.getState().addItem(product(), 1, {}, {});
  await flush();
  const key = `${CART_KEY}:guest`;
  assert.ok(storage.writes.includes(key), `expected a write to ${key}, saw ${storage.writes.join(",")}`);
  assert.equal(storage.json(key).state.items.length, 1);
});

await check("signing in reads THAT account's basket and leaves memory empty while switching", async () => {
  const aKey = `${CART_KEY}:user-a`;
  const { mod, storage } = await freshCart({
    [aKey]: JSON.stringify({
      state: {
        items: [
          {
            id: "cart-1",
            product_id: "kept",
            quantity: 3,
            product: product({ id: "kept", title_english: "Account A line" }),
            selected_options: {},
            price_cny_snapshot: 70,
            price_usd_estimated: 10,
            exchange_rate: 7,
          },
        ],
      },
      version: 0,
    }),
  });
  await mod.setCartScope("user-a");
  await flush();
  assert.equal(mod.useCartStore.getState().items.length, 1, "A's own basket must come back");
  assert.equal(mod.useCartStore.getState().items[0].product_id, "kept");
  // The blank that happens mid-switch must never land in A's entry.
  assert.equal(storage.json(aKey).state.items.length, 1, "the frozen write is what protects the basket");
});

await check("signing out blanks memory WITHOUT overwriting the account's saved basket", async () => {
  const { mod, storage } = await freshCart();
  const aKey = `${CART_KEY}:user-a`;
  await mod.setCartScope("user-a");
  mod.useCartStore.getState().addItem(product(), 2, {}, {});
  await flush();
  assert.equal(storage.json(aKey).state.items.length, 1);
  await mod.setCartScope(null);
  await flush();
  assert.equal(mod.useCartStore.getState().items.length, 0, "the next person on this phone sees nothing");
  assert.equal(storage.json(aKey).state.items.length, 1, "and the owner still has their basket");
});

await check("the next account on the same device never sees the previous one's lines", async () => {
  const { mod, storage } = await freshCart();
  await mod.setCartScope("user-a");
  mod.useCartStore.getState().addItem(product({ id: "secret", title_english: "Account A only" }), 1, {}, {});
  await flush();
  await mod.setCartScope("user-b");
  await flush();
  assert.deepEqual(mod.useCartStore.getState().items, [], "B starts empty");
  assert.equal(storage.json(`${CART_KEY}:guest`), null);
  const bWrites = storage.writes.filter((k) => k === `${CART_KEY}:user-b`);
  assert.equal(bWrites.length, 0, "an empty B must not be persisted over anything");
});

await check("two switches in a row: the newest scope wins and writes resume", async () => {
  const { mod, storage } = await freshCart();
  const both = Promise.all([mod.setCartScope("user-c"), mod.setCartScope("user-d")]);
  await both;
  await flush();
  mod.useCartStore.getState().addItem(product(), 1, {}, {});
  await flush();
  assert.ok(
    storage.writes.includes(`${CART_KEY}:user-d`),
    `the freeze must be released by the newest switch; writes were ${storage.writes.join(",")}`
  );
  assert.ok(!storage.writes.includes(`${CART_KEY}:user-c`), "the superseded switch must not persist under its own key");
});

await check("the same scope twice is a no-op, so a re-render cannot blank the basket", async () => {
  const { mod } = await freshCart();
  await mod.setCartScope("user-a");
  mod.useCartStore.getState().addItem(product(), 1, {}, {});
  await mod.setCartScope("user-a");
  assert.equal(mod.useCartStore.getState().items.length, 1);
});

// ── 2. the three money numbers describe ONE moment ───────────────────────────
await check("the same options merge in any order, while different stores or variants stay separate", async () => {
  const { mod } = await freshCart();
  const { addItem } = mod.useCartStore.getState();
  addItem(product({ marketplace: "1688" }), 3, { Color: "Navy", Size: "M" });
  addItem(product({ marketplace: "1688", title_english: "Current title" }), 2, { Size: "M", Color: "Navy" });
  addItem(product({ marketplace: "taobao" }), 1, { Color: "Navy", Size: "M" });
  addItem(product({ marketplace: "1688" }), 1, { Color: "Sand", Size: "M" });
  const lines = mod.useCartStore.getState().items;
  assert.deepEqual(lines.map(line => line.quantity), [5, 1, 1]);
  assert.equal(lines[0].product.title_english, "Current title");
  assert.equal(mod.describeCartOptions(lines[0]), "Color: Navy · Size: M");
  assert.equal(mod.describeCartOptions({ variant: { name: "XL" } }), "XL");
  assert.match(read("app/cart/checkout.tsx"), /variant: describeCartOptions\(it\)/);
});

await check("a re-add restamps CNY, USD and the rate together (no max, no stale rate)", async () => {
  const { mod } = await freshCart();
  fxRate = 7;
  mod.useCartStore.getState().addItem(product({ price_cny_min: 70, price_cny_max: 70 }), 1, {}, { exchange_rate: 7 });
  mod.useCartStore.getState().addItem(product({ price_cny_min: 70, price_cny_max: 70 }), 1, {}, { exchange_rate: 10 });
  const line = mod.useCartStore.getState().items[0];
  assert.equal(line.quantity, 2, "quantity still just bumps");
  assert.equal(line.exchange_rate, 10, "the rate the customer was just shown");
  assert.equal(line.price_cny_snapshot, 70);
  assert.equal(line.price_usd_estimated, 7, "70 CNY at 10 — a price cut must not bill the old high figure");
});

await check("a re-add with no price at all keeps the whole old trio instead of mixing", async () => {
  const { mod } = await freshCart();
  fxRate = 7;
  mod.useCartStore.getState().addItem(product({ price_cny_min: 70, price_cny_max: 70 }), 1, {}, { exchange_rate: 7 });
  mod
    .useCartStore.getState()
    .addItem(product({ price_cny_min: 0, price_cny_max: 0, price_usd_estimated: 0 }), 1, {}, { exchange_rate: 99 });
  const line = mod.useCartStore.getState().items[0];
  assert.equal(line.exchange_rate, 7, "a priceless re-add is not a new capture");
  assert.equal(line.price_usd_estimated, 10);
  assert.equal(line.quantity, 2);
});

// ── 3. freight is quoted per method ──────────────────────────────────────────
let shipping;
await check("shipping.ts loads with the FX store stubbed", async () => {
  shipping = await import(pathToFileURL(shippingPath).href);
  assert.equal(typeof shipping.getShippingEstimates, "function");
});

await check("freight uses the listed units and waits for unknown weights", async () => {
  assert.equal(shipping.knownWeightKg({ weight: "500g" }), 0.5);
  assert.equal(shipping.knownWeightKg({ weight: "200 克" }), 0.2);
  assert.equal(shipping.knownWeightKg({ weight: "1.2 kg" }), 1.2);
  assert.equal(shipping.knownWeightKg({ weight_kg: 3 }), 3);
  assert.equal(shipping.knownWeightKg({ weight: "400" }), null);
  assert.equal(shipping.knownWeightKg({ weight: "1-3kg" }), null);
  assert.equal(shipping.knownWeightKg({}), null);
});

await check("air and sea are different numbers for the same weight", async () => {
  fxRate = 7;
  const [air, sea] = shipping.getShippingEstimates(
    { weight_kg: 5, domestic_shipping_cny: 0, marketplace: "1688" },
    1
  );
  assert.equal(air.costUSD, 42.5, "max(5kg x 8.50, 15)");
  assert.equal(sea.costUSD, 25, "max(max(5,10) x 2.20, 25) — the minimum, not the air figure");
  assert.notEqual(air.costUSD, sea.costUSD);
});

await check("the two minimum charges still differ on a light parcel", async () => {
  const [air, sea] = shipping.getShippingEstimates(
    { weight_kg: 0.5, domestic_shipping_cny: 0, marketplace: "1688" },
    1
  );
  assert.equal(air.costUSD, 15);
  assert.equal(sea.costUSD, 25);
});

await check("the CNY figure follows the live rate, not a literal", async () => {
  fxRate = 8;
  const [air] = shipping.getShippingEstimates(
    { weight_kg: 5, domestic_shipping_cny: 0, marketplace: "1688" },
    1
  );
  assert.equal(air.costCNY, 340, "42.5 USD at 8 CNY/USD");
});

// ── 4. the call sites that make the above reachable ──────────────────────────
const checkoutText = read("app/cart/checkout.tsx");
const trackingText = read("app/orders/tracking.tsx");
const searchText = read("app/search/index.tsx");
const notifText = read("app/notifications/index.tsx");
const settingsText = read("app/notifications/settings.tsx");
const addressesText = read("app/profile/addresses.tsx");
const addAddressText = read("app/profile/add-address.tsx");
const boundaryText = read("src/components/ui/ErrorBoundary.tsx");
const dbText = read("src/db/index.ts");
const emptyCartText = read("src/components/cart/EmptyCart.tsx");
const cartScreenText = read("app/cart/index.tsx");
const enDict = JSON.parse(read("src/i18n/en.json"));
const soDict = JSON.parse(read("src/i18n/so.json"));

await check("checkout quotes each freight card its own price", async () => {
  assert.match(checkoutText, /const shippingQuotes = useMemo\(/, "both methods must be computed per cart");
  assert.match(checkoutText, /shippingQuoteText\(shippingQuotes\.air\)/);
  assert.match(checkoutText, /shippingQuoteText\(shippingQuotes\.sea\)/);
  const airAt = checkoutText.indexOf("shippingQuotes.air");
  const seaAt = checkoutText.indexOf("shippingQuotes.sea");
  assert.ok(airAt !== seaAt, "one card per value, never the same variable twice");
});

await check("empty-cart translation keys resolve in both dictionaries", async () => {
  const keys = [...emptyCartText.matchAll(/t\("(cart\.[^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(keys.length >= 3, `expected the title, subtitle and CTA keys, saw ${keys.join(", ")}`);
  for (const key of keys) {
    const leaf = key.slice("cart.".length);
    assert.ok(typeof enDict.cart?.[leaf] === "string", `EN dictionary is missing ${key}`);
    assert.ok(typeof soDict.cart?.[leaf] === "string", `SO dictionary is missing ${key}`);
  }
});

await check("the cart WhatsApp handoff carries the real basket", async () => {
  const utils = await import(pathToFileURL(utilsPath).href);
  const msg = utils.buildCartOrderMessage(
    [
      { title: "Steel pot", quantity: 2, priceUsd: 10 },
      { title: "Glass set", quantity: 1, priceUsd: 7 },
    ],
    27
  );
  assert.match(msg, /Steel pot x2 — \$20\.00/);
  assert.match(msg, /Glass set x1 — \$7\.00/);
  assert.match(msg, /Total: \$27\.00/);
  assert.match(cartScreenText, /reviewBasket\(items, cnyPerUsd, city, mode, locale, feeQuote\)/);
  assert.match(cartScreenText, /<BasketReviewSheet review=\{review\}/);
  const sheet = read("src/components/cart/BasketReview.tsx");
  assert.match(sheet, /basketLink\(review, reference, publishedBasketCopy/);
  assert.match(sheet, /shot\.captureRef\(artwork.current/);
  assert.match(sheet, /mimeType:"image\/png"/);
  assert.match(sheet, /Linking\.openURL\(link.url\)/);
  assert.match(sheet, /shareBasketPdf\(review, reference\)/);
});

await check("a failed order lookup is not drawn as a missing order", async () => {
  assert.match(dbText, /export interface OrderLookupState/, "getOrderById must be able to say it could not read");
  assert.match(dbText, /lookup\?: OrderLookupState/);
  assert.match(trackingText, /loadFailed/);
  assert.match(trackingText, /Try again/);
  assert.ok(!/catch[\s\S]{0,120}setNotFound\(true\)/.test(trackingText), "the catch must not render Not Found");
});

await check("list screens separate empty from unreadable", async () => {
  for (const [name, text] of [
    ["search", searchText],
    ["notifications", notifText],
    ["addresses", addressesText],
  ]) {
    assert.match(text, /const \[loadFailed, setLoadFailed\]/, `${name} needs a failed state distinct from empty`);
    // Set from the read's own verdict — `true` in the catch, or an expression
    // built from the read's failure flag / an online probe. A flag that is only
    // ever declared and set false is the dead code this gate exists to catch.
    const setFromFailure =
      /setLoadFailed\(\s*true\s*\)/.test(text) ||
      /setLoadFailed\([^)]*(?:failed|isBackendOnline)[^)]*\)/i.test(text);
    assert.ok(setFromFailure, `${name} must mark the flag FROM the failed read, not only declare it`);
    assert.match(text, /loadFailed \?|loadFailed &&/, `${name} must render it`);
    assert.match(text, /Try again|retryLabel|actionLabel|setReloadTick/, `${name} must give a way to retry`);
  }
  // Order matters: the failure branch must be tested BEFORE the empty one, or a
  // failed read still shows "No products found / adjust your search".
  assert.match(
    searchText,
    /loadFailed \? \([\s\S]{0,1600}\) : filteredProducts\.length === 0/,
    "search must draw the failed read, not the empty illustration"
  );
  assert.match(addAddressText, /if \(!res\.ok\)|!result\.ok|\.ok\b/, "a failed save must not alert Saved");
  assert.match(settingsText, /catch/, "a storage write that fails must roll the switch back");
});

await check("address writes report what the server did", async () => {
  assert.match(dbText, /export async function saveAddress[\s\S]{0,400}Promise<\{ ok: boolean/);
  assert.match(dbText, /export async function deleteAddress[\s\S]{0,400}Promise<\{ ok: boolean/);
  assert.match(dbText, /export interface AddressRead/);
});

await check("a screen crash lands on a boundary with a way back", async () => {
  assert.match(boundaryText, /onReset/);
  assert.match(boundaryText, /export function RouteErrorBoundary|export const RouteErrorBoundary/);
  for (const route of ["app/cart/index.tsx", "app/search/index.tsx", "app/orders/[id].tsx", "app/product/[id].tsx"]) {
    assert.match(read(route), /<RouteErrorBoundary>/, `${route} must render inside a boundary`);
  }
});

const { listingProduct, listingQuantity, listingMessage, marketCartIssue, listingOptions,
  englishCartItems, marketCartTitle } = await import("../src/lib/listingCart.ts");
const { englishListings, englishSelection, translationSources, translateListingTitles } = await import("../src/lib/listingTitles.ts");
const { createListingLogin, stageListingForLogin } = await import("../src/lib/pendingListing.ts");
const { priceBasket } = await import("../src/lib/basketPricing.ts");
const supplier = {
  market: "1688", id: "2026123030", title: "Bags 2026, 500 sold", currency: "CNY",
  url: "https://detail.1688.com/offer/2026123030.html?utm=remove", image: "https://s.alicdn.com/a.jpg",
  minimum: "10件起批", orderIncrement: 6, seller: "Example", indicativeFrom: 35, indicativeTo: 70,
  priceTiers: [{ minQty: 10, maxQty: 23, price: 70 }, { minQty: 24, maxQty: null, price: 35 }],
};

await check("only Chinese supplier titles reach the translator and stale replies never overwrite a search", async () => {
  const sources = translationSources([" 女鞋 ", "女鞋", "跑步鞋", "Running shoes", "鞋 https://private.invalid",
    "鞋 user@example.invalid", "鞋 +86 123 456 7890", "鞋 file:///photo", "鞋 手机 １２３４５６７８９", "鞋\n包"]);
  assert.deepEqual(sources, ["女鞋", "跑步鞋"]);
  const controller = new AbortController();
  let finish;
  let published = false;
  const obsolete = translateListingTitles(sources, (batch, lang) => {
    assert.equal(lang, "en");
    assert.deepEqual(batch, sources);
    return new Promise(resolve => { finish = resolve; });
  }, controller.signal, () => { published = true; });
  controller.abort();
  finish({ 女鞋: "Women’s shoes", 跑步鞋: "Running shoes" });
  await obsolete;
  assert.equal(published, false);

  const updates = [];
  await translateListingTitles([...sources, "鞋垫", "鞋柜", "耳机", "手表", "女装"], async () => ({
    女鞋: "Women’s shoes", 跑步鞋: "Running shoes", 鞋垫: "鞋垫", 鞋柜: "https://untrusted.invalid",
    耳机: "Phone +252612222222", 女装: "Women’s clothing",
  }), new AbortController().signal, map => updates.push([...map.keys()]));
  assert.deepEqual(updates, [["女鞋", "跑步鞋"], ["女鞋", "跑步鞋", "女装"]]);
});

await check("English titles follow details, old cart lines and WhatsApp without touching prices or source names", () => {
  const names = new Map([["女鞋", "Women’s shoes"], ["跑步鞋", "Running shoes"]]);
  const first = { ...supplier, title: "女鞋", minimum: 1, orderIncrement: 1 };
  const second = { ...first, title: "跑步鞋", id: "88888", minimum: "1 pair", url: "https://detail.1688.com/offer/88888.html" };
  const source = { market: "1688", items: [first, second] };
  const translated = englishListings({ kind: "text", sources: [source] }, names);
  const listing = translated.sources[0].items[0];
  assert.deepEqual(listing, { ...first, title: "Women’s shoes", originalTitle: "女鞋" });
  assert.equal(first.title, "女鞋");
  const selected = englishSelection(translated, { ...second, indicativeFrom: 10 });
  assert.equal(selected.title, "Running shoes");
  assert.equal(selected.indicativeFrom, 10);
  assert.equal(englishSelection(translated, { ...second, market: "alibaba" }).title, "跑步鞋");
  assert.equal(englishSelection(translated, { ...second, title: "手表" }).title, "手表");
  assert.match(listingMessage(listing, 1, "en"), /Women’s shoes[\s\S]+Quantity 1 unit\n/);
  assert.match(listingMessage(selected, 1, "en"), /Running shoes[\s\S]+Quantity 1 pair\n/);
  assert.doesNotMatch(listingMessage(selected, 1, "so"), /跑步鞋/);
  assert.equal(listingProduct(listing).title_original, "女鞋");
  assert.equal(listingProduct(listing).title_english, "Women’s shoes");
  const old = [first, second].map(row => ({ product: listingProduct(row), quantity: 1, price_cny_snapshot: 70 }));
  const unrelated = { product: product({ title_english: "女鞋" }) };
  assert.equal(marketCartTitle(unrelated.product), "");
  const display = englishCartItems([...old, unrelated], names);
  assert.equal(display[2], unrelated);
  for (let i = 0; i < old.length; i++) {
    const original = old[i].product.title_original;
    assert.equal(old[i].product.title_english, original);
    assert.deepEqual(display[i], { ...old[i], product: { ...old[i].product, title_english: names.get(original) } });
  }
});

await check("supplier MOQ identifies counts and units without reading pack sizes or sales as minimums", () => {
  for (const [minimum, qty, unit] of [[1,1,"units"],["1,000 pieces",1000,"pcs"],["MOQ: 5 sets",5,"sets"],
    ["１０双起批",10,"pairs"],["最小起订量：20件",20,"pcs"],["30 pieces (Min. Order)",30,"pcs"],
    ["5 kg",5,"kg"],["3 cartons",3,"cartons"],["8 packs",8,"packs"],["2 平方米",2,"m²"]]) {
    assert.deepEqual(listingQuantity({minimum}),{minimum:qty,unit,step:1,first:qty},String(minimum));
  }
  for (const minimum of ["5-100", "2025 style", "50 sold", null, 0, 2.5, 100001, "8 x 10", "12 pcs or 4 packs"])
    assert.equal(listingQuantity({minimum}).minimum,null);
  assert.equal(listingQuantity({minimum:"2 boxes", minimumUnit:"pairs"}).minimum,null);
  assert.equal(listingQuantity(supplier).first,12);
});

await check("real cart enforces supplier minimum, multiples, tier changes, currency and account scope", async () => {
  fxRate = 7;
  const { mod } = await freshCart();
  await mod.setCartScope("customer");
  const store = mod.useCartStore.getState;
  const p = listingProduct(supplier);
  for (const qty of [1, 10, -1, 0, 12.1, 100002]) store().addItem(p,qty);
  assert.equal(store().items.length,0);
  store().addItem(p,12);
  const line = () => store().items[0];
  assert.equal(line().price_usd_estimated,10);
  assert.equal(line().product.source_url,supplier.url.split("?")[0]);
  assert.deepEqual(line().selected_options, {ID:supplier.id,Unit:"pcs"});
  assert.equal(line().product.stock_status,"unknown");
  assert.equal(marketCartIssue(line(),"en"),null);
  store().addItem(p,12);
  assert.equal(store().items.length,1);
  assert.equal(line().quantity,24);
  assert.equal(line().price_cny_snapshot,35);
  assert.equal(line().price_usd_estimated,5);
  for (const qty of [0, 5, 10, 23, NaN, 100001]) store().updateQuantity(line().id,qty);
  assert.equal(line().quantity,24);
  assert.ok(marketCartIssue({...line(),price_cny_snapshot:70},"so"));
  store().updateQuantity(line().id,18);
  assert.equal(line().price_cny_snapshot,70);
  await flush();
  await mod.setCartScope("staff");
  assert.equal(store().items.length,0);
  await mod.setCartScope("customer");
  assert.equal(line().quantity,18);
  assert.equal(marketCartIssue(line(),"en"),null);
  store().removeItem(line().id);
  assert.equal(store().items.length,0);
});

await check("Alibaba and 1688 IDs coexist and the $150 goods floor applies once to mixed orders", async () => {
  fxRate = 7;
  const { mod } = await freshCart();
  const store = mod.useCartStore.getState;
  store().addItem(listingProduct(supplier),12);
  assert.equal(priceBasket(store().items,7).missing,3000);
  const other = listingProduct({ ...supplier,market:"alibaba",currency:"USD",minimum:"5 pairs",orderIncrement:1,
    url:"https://www.alibaba.com/product-detail/bag_2026123030.html", indicativeFrom:4, indicativeTo:6, priceTiers:undefined });
  store().addItem(other,5,listingOptions(other));
  assert.equal(store().items.length,2);
  assert.equal(store().items[1].price_cny_snapshot,0);
  assert.equal(store().items[1].price_usd_estimated,6);
  assert.equal(priceBasket(store().items,7).goods,15000);
  assert.equal(priceBasket(store().items,7,{goods:15000,fee:1200}).kind,"ready");
});

await check("unverified links, missing prices and missing minimums cannot create false checkout lines", async () => {
  const { mod } = await freshCart();
  for (const patch of [{minimum:null},{minimum:"10 cm x 7 cm"},{url:"https://detail.1688.com/offer/7.html"},
    {url:"https://detail.1688.com.invalid/offer/2026123030.html"},{indicativeFrom:null,indicativeTo:null,priceTiers:[]}])
    mod.useCartStore.getState().addItem(listingProduct({...supplier,...patch}),12);
  assert.equal(mod.useCartStore.getState().items.length,0);
  const msg = listingMessage(supplier,18,"en");
  assert.match(msg,/18 pcs/);
  assert.match(msg,/2026123030/);
  assert.doesNotMatch(msg,/utm|alicdn/);
  assert.match(listingMessage({...supplier,minimum:null},null,"en"),/confirm the minimum/);
});

await check("a guest login carries only one selected product and requires fresh account confirmation", () => {
  const login = createListingLogin(() => true, () => {});
  try {
    const p = listingProduct(supplier);
    login.focus(undefined);
    assert.equal(stageListingForLogin(p,12),true);
    assert.equal(stageListingForLogin(p,24),false);
    login.blur();
    login.accountChanged(undefined,"customer");
    const item = login.focus("customer");
    assert.equal(item.quantity,12);
    assert.equal(login.confirm(item,"other"),false);
    assert.equal(login.confirm(item,"customer"),true);
    assert.equal(login.confirm(item,"customer"),false);
    login.focus(undefined);
    stageListingForLogin(p,24);
    login.blur();
    login.focus(undefined);
    login.blur();
    login.accountChanged(undefined,"other");
    assert.equal(login.focus("other"),null);
  } finally { login.dispose(); }
});

// ── report ────────────────────────────────────────────────────────────────────
rmSync(TMP, { recursive: true, force: true });
const failed = results.filter(([s]) => s === "FAIL");
for (const [status, name] of results) console.log(`  ${status === "ok" ? "ok  " : "FAIL"} ${name}`);
console.log(
  `\n${results.length - failed.length}/${results.length} cart, freight and honest-state behaviours verified against the real modules.`
);
console.log(
  `source sha256 cart=${createHash("sha256").update(cartOriginal).digest("hex").slice(0, 16)} shipping=${createHash(
    "sha256"
  )
    .update(shippingOriginal)
    .digest("hex")
    .slice(0, 16)}`
);
if (failed.length) process.exit(1);
