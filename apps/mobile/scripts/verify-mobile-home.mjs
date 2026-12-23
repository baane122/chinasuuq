import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as api from "../src/api/mobileHome.ts";

import { createPublicationSource } from "../src/api/publication.ts";
const { mobileHomeSchema, defaultHome, scheduledHome, bannerText } = api;
const createMobileHomeSource = (storage, read) =>
  createPublicationSource("@chinasuuq:mobile_home:home_v1", defaultHome, mobileHomeSchema, storage, read);
const [shopper, recipient, friends] = defaultHome.slides;
const image = "https://athkmrvsaijwgsyvwrbp.supabase.co/storage/v1/object/public/mobile-banners/22b05f21-2c65-4830-83ef-aee34bc9d197.webp";
const startsAt = "2026-12-23T04:00:00.000Z";
const endsAt = "2026-12-24T04:00:00.000Z";
const start = Date.parse(startsAt), end = Date.parse(endsAt);
const promo = { ...shopper, image, tone: "ink", action: "1688", startsAt, endsAt };
const published = { ...defaultHome, rotationSeconds: 3, autoplay: false, slides: [promo, { ...friends, enabled: false }] };

assert.deepEqual(mobileHomeSchema.parse(defaultHome), defaultHome);
assert.deepEqual(mobileHomeSchema.parse(published), published);
assert.deepEqual(bannerText(shopper, true, "Bosaso"), ["Shiinaha", "ilaa Bosaso.", "Soo iibso"]);
assert.deepEqual(bannerText(shopper, false, "Hargeisa"), ["From China", "to Hargeisa.", "Shop now"]);
for (const changes of [
  { version: 2 }, { rotationSeconds: 2 }, { rotationSeconds: 16 }, { rotationSeconds: 6.5 },
  { autoplay: "true" }, { slides: [] }, { slides: [shopper, shopper] }, { slides: [{ ...shopper, enabled: false }] },
  { slides: Array.from({ length: 7 }, (_, i) => ({ ...shopper, id: "a" + i })) },
]) assert.equal(mobileHomeSchema.safeParse({ ...defaultHome, ...changes }).success, false);
for (const changes of [
  { id: "bad id" }, { action: "https://example.org" }, { art: "missing" }, { tone: "black" },
  { image: image.replace("https", "http") }, { image: image + "?secret=1" }, { image: image.replace("webp", "svg") },
  { image: image.replace("mobile-banners", "other") }, { image: image.replace("supabase.co", "supabase.co.example.org") },
  { startsAt: "2026-02-31T00:00:00Z" }, { startsAt: "2026-12-01T04:00:00" }, { startsAt: endsAt, endsAt },
  { so: { ...shopper.so, line1: " " } }, { en: { ...shopper.en, line2: "x".repeat(23) } },
  { en: { ...shopper.en, cta: "x".repeat(21) } },
]) assert.equal(mobileHomeSchema.safeParse({ ...defaultHome, slides: [{ ...shopper, ...changes }] }).success, false);

assert.deepEqual(scheduledHome(published, start - 1), { active: defaultHome, nextChange: start });
assert.deepEqual(scheduledHome(published, start), { active: { ...published, slides: [promo] }, nextChange: end });
assert.deepEqual(scheduledHome(published, end), { active: defaultHome, nextChange: Infinity });
const ordered = { ...published, slides: [friends, ...published.slides.slice(0, 1), recipient] };
assert.deepEqual(scheduledHome(ordered, start).active.slides, [friends, promo, recipient]);
console.log("  ok   mobile banner schema, bilingual copy, destinations, ordering and UTC schedule boundaries");

let stored = "bad JSON";
const storage = {
  async getItem() { return stored; },
  async setItem(_, serialized) { stored = serialized; },
};
let calls = 0;
let row = { value: published, updated_at: startsAt };
const source = createMobileHomeSource(storage, async () => { calls++; return row; });
assert.deepEqual(await source.cached(), defaultHome);
const [first, second] = await Promise.all([source.refresh(), source.refresh()]);
assert.equal(calls, 1);
assert.deepEqual(first, published);
assert.deepEqual(second, published);
row = { ...row, value: { version: 9 } };
assert.deepEqual(await source.refresh(), published);
const offline = createMobileHomeSource(storage, async () => { throw Error("offline"); });
assert.deepEqual(await offline.refresh(), published);
assert.deepEqual(scheduledHome(await offline.cached(), end).active, defaultHome);
row = null;
assert.deepEqual(await source.refresh(), defaultHome);
assert.deepEqual(JSON.parse(stored), defaultHome);
let resolveCache;
const delayed = createMobileHomeSource({
  getItem: () => new Promise((resolve) => { resolveCache = resolve; }),
  setItem: async () => { throw Error("device full"); },
}, async () => ({ value: published, updated_at: startsAt }));
const pending = delayed.cached();
assert.deepEqual(await delayed.refresh(), published);
resolveCache(JSON.stringify(defaultHome));
assert.deepEqual(await pending, published);
console.log("  ok   cold start, offline cache, failure, concurrent refresh, stale storage and publication reset");

// Render the actual component with lightweight native views. Exercise the handlers
// to ensure each allowed action opens the existing app route, never a supplied URL.
const buttons = [], images = [], routes = [];
const View = ({ children }) => children;
const mocks = {
  "react": React,
  "react/jsx-runtime": await import("react/jsx-runtime"),
  "react-native": {
    Animated: { View, Value: class { interpolate() { return 0; } } },
    AppState: { currentState: "active" }, Easing: { inOut() {} }, StyleSheet: { create: (s) => s },
    View, Text: View, ScrollView: View, useWindowDimensions: () => ({ width: 390 }),
    TouchableOpacity: (props) => { buttons.push(props); return props.children; },
  },
  "expo-router": { useRouter: () => ({ push: (route) => routes.push(route) }), useFocusEffect() {} },
  "expo-image": { Image: (props) => { images.push(props); return null; } },
  "expo-linear-gradient": { LinearGradient: View },
  "react-native-svg": { __esModule: true, default: View, Path: View },
  "lucide-react-native": { ArrowRight: View, Pause: View, Plane: View, Play: View, ScanLine: View },
  "@/lib/theme": { COLORS: {}, FONTS: {} },
  "@/lib/useReduceMotion": { usePrefersReduceMotion: () => false },
  "@/api/mobileHome": api,
};
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const { outputText } = ts.transpileModule(read("src/components/home/OrangeCampaigns.tsx"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const components = {};
new Function("exports", "require", outputText)(components, (name) => mocks[name] ?? name);
function render(config, so = false) {
  buttons.length = images.length = 0;
  return renderToStaticMarkup(React.createElement(components.OrangeCampaigns, { campaigns: config, so, visible: true }));
}
const cards = (slides) => ({ ...defaultHome, slides, autoplay: false });
assert.match(render(cards([promo]), true), /ilaa Hargeisa/);
assert.equal(buttons.length, 1);
assert.equal(images[0].source.uri, image);
assert.equal(images[0].contentFit, "cover");
assert.equal(typeof images[0].onError, "function");
render(defaultHome);
assert.equal(buttons.filter((b) => b.accessibilityState).length, 3);
assert.equal(buttons.at(-1).accessibilityLabel, "Pause banners");
const markets = ["1688", "alibaba", "yiwugo", "chinagoods"];
const actions = ["search", "markets", "photo", "categories", "basket", ...markets];
for (const action of actions) {
  render(cards([{ ...shopper, action }]));
  buttons[0].onPress();
}
assert.deepEqual(routes, [
  "/search", "/(tabs)/markets", { pathname: "/search", params: { photo: "1" } },
  "/(tabs)/categories", "/(tabs)/basket", ...markets.map((marketplace) => ({ pathname: "/search", params: { marketplace } })),
]);
render(cards(markets.map((id) => ({ ...shopper, id }))));
assert.equal(buttons.filter((b) => b.accessibilityState).length, 4);
assert.match(read("app/(tabs)/home.tsx"), /Promise\.all\(\[.*refreshCampaigns\(\)/);
assert.match(read("src/components/home/useMobileHome.ts"), /from\("mobile_home"\)\.select\("value,updated_at"\)\.eq\("key", "home_v1"\)\.maybeSingle\(\)/);
console.log("  ok   rendered carousel, custom image, dots, pause, all nine tap actions and refresh wiring");
