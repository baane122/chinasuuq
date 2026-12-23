#!/usr/bin/env node
/**
 * verify-webview-perf.mjs — guards the marketplace WebView load path.
 *
 * The Chinese marketplaces are heavy enough that OUR work has to be nearly
 * free. This gate pins the four performance decisions that keep every
 * marketplace screen fast:
 *   1. the 70KB full suite is installed ONCE per document;
 *   2. a SPA route re-arms resident scripts through ~200-byte hooks;
 *   3. the market-nav deep sweep is not woken by every mutation burst;
 *   4. language/currency toggles re-use resident hooks instead of re-sending
 *      the 17KB translation or USD scripts.
 *
 * Run from apps/mobile:  npm run verify:webviewperf
 * No device, no network.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const SCREEN = read("src/components/staff/StaffMarketplaceBrowser.tsx");
const AI = read("src/lib/webviewScripts.ai.ts");
const CAPTURE = read("src/lib/webviewScripts.ts");
const USD = read("src/lib/webviewUsd.ts");

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(["ok", name]);
  } catch (e) {
    results.push(["FAIL", `${name} — ${String(e?.message ?? e).split("\n")[0].slice(0, 220)}`]);
  }
}

check("full suite is installed at most once per document", () => {
  assert.match(SCREEN, /if \(webRef\.current && !installedSuiteRef\.current\)/, "onLoadEnd re-sends the full suite after onProgress already installed it");
  assert.match(SCREEN, /installedSuiteRef\.current = false;/, "a new document does not re-arm the install guard");
});

check("SPA route re-arms resident scripts instead of re-sending the suite", () => {
  assert.match(SCREEN, /const runRouteScripts = useCallback\(/, "no cheap route path");
  assert.match(SCREEN, /window\.__csCaptureRun&&window\.__csCaptureRun\(\)/, "capture is not re-armed");
  assert.match(SCREEN, /window\.__csHideNavRun&&window\.__csHideNavRun\(\)/, "market-nav cleanup is not re-armed");
  assert.match(SCREEN, /window\.__csUsdRun&&window\.__csUsdRun\(\)/, "USD overlay is not re-armed");
  assert.match(SCREEN, /window\.__csAiTrRun&&window\.__csAiTrRun\(\)/, "translation is not re-armed");
  const route = SCREEN.slice(SCREEN.indexOf("const runRouteScripts"), SCREEN.indexOf("// NAV-ping-driven"));
  assert.ok(!route.includes("AI_TRANSLATE_SCRIPT"), "route path still ships the full translation script");
  assert.ok(!route.includes("PRODUCT_CAPTURE_SCRIPT"), "route path still ships the full capture script");
  assert.ok(!route.includes("HIDE_MARKET_NAV_SCRIPT"), "route path still ships the full nav-hide script");
});

check("route path is chosen only when the installed state matches", () => {
  assert.match(SCREEN, /suiteMatchesCurrent\(\)/, "no comparison of installed vs current language/rate");
  const dispatch = SCREEN.slice(SCREEN.indexOf("const dispatch ="), SCREEN.indexOf("}, [runPerPageScripts, runRouteScripts"));
  assert.match(dispatch, /installedSuiteRef\.current/, "route path can run before the suite exists");
  assert.match(dispatch, /runRouteScripts\(webRef\.current, delay\)/, "matching state does not take the cheap path");
});

check("language and currency toggles re-use resident hooks", () => {
  assert.match(SCREEN, /hadLanguage && installedSuiteRef\.current/, "language switch always re-sends the translation script");
  assert.match(SCREEN, /installedUsdRef\.current && installedRateRef\.current === fxRate/, "same-rate USD toggle re-sends the overlay");
});

check("WebView native listeners use stable callback identities", () => {
  assert.match(SCREEN, /onNavigationStateChange=\{handleNavigationStateChange\}/, "native nav listener is an inline arrow");
  assert.match(SCREEN, /onShouldStartLoadWithRequest=\{handleShouldStartLoad\}/, "request interceptor is an inline arrow");
  assert.match(SCREEN, /const handleNavigationStateChange = useCallback\(/);
  assert.match(SCREEN, /const handleShouldStartLoad = useCallback\(/);
  assert.match(SCREEN, /const BLOCKED_APP_SCHEMES = new Set\(\[/, "scheme set is rebuilt inside the interceptor");
});

check("delayed injections and capture polls cannot outlive the screen", () => {
  assert.match(SCREEN, /const mountedRef = useRef\(true\)/, "no mounted guard");
  assert.match(SCREEN, /pendingTimersRef\.current\.forEach\(clearTimeout\)/, "timer registry is not cleared on unmount");
  assert.match(SCREEN, /scheduleWhenMounted\(post, delay\)/, "injection timers bypass the registry");
  assert.ok(!/setTimeout\(post, delay\)/.test(SCREEN), "an untracked injection timer survived");
});

check("scripts expose cheap route hooks", () => {
  assert.match(AI, /window\.__csAiTrRun = function/, "translation hook missing");
  assert.match(CAPTURE, /window\.__csCaptureRun = function/, "capture hook missing");
  assert.match(CAPTURE, /window\.__csHideNavRun = function/, "nav-hide hook missing");
  assert.match(USD, /window\.__csUsdRun = function/, "USD hook missing");
});

check("market-nav deep sweep is not mutation-driven", () => {
  const fast = CAPTURE.match(/window\.__cs\.add\("marketNav", \{[\s\S]*?\}\);/)?.[0] ?? "";
  const deep = CAPTURE.match(/window\.__cs\.add\("marketNavDeep", \{[\s\S]*?\}\);/)?.[0] ?? "";
  assert.ok(fast.includes("watches: true"), "the cheap selector pass must still react to mutations");
  assert.ok(deep.includes("watches: false"), "the expensive getComputedStyle sweep must not react to mutations");
  assert.ok(!/marketNav[\s\S]{0,120}runDeep\(\)/.test(fast), "deep sweep still runs on the mutation-driven task");
});

check("injected payload stays within the documented budget", () => {
  const budget = (source, name, marker) => {
    const from = source.indexOf(marker);
    const start = source.indexOf("`", from);
    const end = source.indexOf("`;", start);
    assert.ok(from > -1 && start > from && end > start, `could not measure ${name}`);
    return end - start - 1;
  };
  const total =
    budget(AI, "AI", "export const AI_TRANSLATE_SCRIPT") +
    budget(USD, "USD", "return `(function () {") +
    budget(CAPTURE, "capture", "export const PRODUCT_CAPTURE_SCRIPT") +
    budget(CAPTURE, "nav-hide", "export const HIDE_MARKET_NAV_SCRIPT");
  assert.ok(total < 60000, `mutating script payload is ${total} bytes; expected under 60KB`);
});

const failed = results.filter(([s]) => s === "FAIL");
for (const [status, name] of results) console.log(`  ${status === "ok" ? "ok  " : "FAIL"} ${name}`);
console.log(`\n${results.length - failed.length}/${results.length} WebView performance checks passed.`);
if (failed.length) process.exit(1);
