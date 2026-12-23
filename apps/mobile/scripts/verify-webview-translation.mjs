/**
 * verify-webview-translation.mjs — executable proof for the RN half of the
 * marketplace WebView translation handoff.
 *
 * The other gates prove the client (verify:translate) and the injected page
 * script (verify:translate-inpage). This one pins the wiring between them:
 * every marketplace goes through the SAME screen and SAME injection path, the
 * delayed suite reads the current target instead of a stale state closure, and
 * an answer from a language the customer already left cannot repaint the page.
 *
 * Run from apps/mobile:  npm run verify:webviewtranslate
 * No device, no network.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const SCREEN = read("src/components/staff/StaffMarketplaceBrowser.tsx");
const REGISTRY = read("src/config/marketplaceRegistry.ts");
const STORES = read("src/lib/staffMarketplaceCatalog.ts");
const AI = read("src/lib/webviewScripts.ai.ts");
const RISK = read("src/lib/webviewScripts.risk.ts");
const I18N = read("src/lib/i18n.tsx");

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(["ok", name]);
  } catch (e) {
    results.push(["FAIL", `${name} — ${String(e?.message ?? e).split("\n")[0].slice(0, 220)}`]);
  }
}

const registryBlock =
  REGISTRY.match(/export const MARKETPLACE_REGISTRY[^=]*= \{([\s\S]*?)\n\};/)?.[1] ?? "";
assert.ok(registryBlock, "could not read MARKETPLACE_REGISTRY");
const slugs = [...registryBlock.matchAll(/^  ("1688"|[a-z]+): \{/gm)].map((m) =>
  m[1].replace(/"/g, "")
);
assert.ok(slugs.length >= 5, `expected all marketplaces, saw ${slugs.join(", ")}`);

check("every marketplace uses the one translation-capable WebView screen", () => {
  assert.match(STORES,/MARKETPLACE_SLUGS\.map\(id =>/);
  assert.match(STORES,/homeUrl: MARKETPLACE_REGISTRY\[id\]\.baseUrl/);
  for (const slug of slugs) {
    assert.ok(STORES.includes('/marketplaces/' + slug + '.webp'), slug + " has no staff icon");
  }
  assert.match(SCREEN, /marketplaceBySlug\(params.marketplace\)/);
  assert.match(SCREEN, /<NativeStore .*marketplace=\{store.slug\}/);
  assert.match(SCREEN, /const meta = getStaffMarketplace\(marketplace\)/);
  assert.equal(
    (SCREEN.match(/<WebView\b/g) || []).length,
    1,
    "a second WebView would need its own bridge and injection wiring"
  );
});

check("the delayed suite reads the current language, not a stale closure", () => {
  assert.match(SCREEN, /const lang = translateLangRef\.current;/, "the ref is not read at injection time");
  assert.ok(
    !/JSON\.stringify\(translateLang\)/.test(SCREEN),
    "an injection still uses the state value captured when the timer was armed"
  );
  assert.match(SCREEN, /if \(lang\) \{\s*parts\.push\("window\.__CS_TL="/);
  assert.match(SCREEN, /if \(lang\) \{\s*riskParts\.push\(/);
});

check("app locale seeds the WebView target until an explicit WebView choice", () => {
  assert.match(SCREEN, /Promise\.all\(\[\s*AsyncStorage\.getItem\(TL_KEY\)/, "preferences are still read serially before the page starts");
  assert.match(SCREEN, /resolved = stored \?\? locale/, "first launch still hard-codes English");
  assert.match(SCREEN, /applyLanguage\(locale, false\)/, "a locale restored after first paint cannot retarget the page");
  assert.match(SCREEN, /WEBVIEW_TRANSLATE_EXPLICIT_KEY/, "an explicit WebView choice is not remembered");
  assert.match(I18N, /explicit !== "1"/, "changing the app locale cannot update an uncustomised WebView target");
});

check("risk-wall pages keep the same translation task", () => {
  const riskBranch = SCREEN.slice(
    SCREEN.indexOf("if (riskActiveRef.current)"),
    SCREEN.indexOf("const parts: string[] = []")
  );
  assert.match(riskBranch, /AI_TRANSLATE_SCRIPT/, "a captcha wall drops translation entirely");
});

check("show original clears the target as well as the DOM stamps", () => {
  assert.match(SCREEN, /"window\.__CS_TL=null;"/, "a later injection would translate again");
  assert.match(AI, /var TARGET = window\.__CS_TL;\s*if \(!TARGET\) return true;/);
});

check("a stale-language answer cannot repaint the new target", () => {
  assert.match(SCREEN, /gen !== translateGenRef\.current/, "no generation guard on the answer");
  assert.match(SCREEN, /targetLang !== translateLangRef\.current\) return/, "a request queued before Show Original is still accepted");
  assert.match(SCREEN, /new Set\(failed\)/, "answered and failed strings are not partitioned before injection");
  assert.match(SCREEN, /applyToPage\(answered, answeredTranslated, gen\)/);
  assert.match(SCREEN, /releaseToPage\(failed, gen\)/);
  assert.match(SCREEN, /releaseToPage\(originals, gen\)/);
  assert.match(
    SCREEN,
    /translateGenRef\.current \+= 1;[\s\S]{0,500}translateQueueRef\.current = \{ lang: "", texts: \[\] \}/,
    "changing language must retire queued and in-flight work"
  );
  assert.match(SCREEN, /queue\.lang && queue\.lang !== targetLang[\s\S]{0,300}translateGenRef\.current \+= 1/);
});

check("the page posts before it stamps nodes as requested", () => {
  const postAt = AI.indexOf("postMessage(JSON.stringify");
  const stampAt = AI.indexOf('p.setAttribute("data-cs-orig", key)');
  assert.ok(postAt > 0, "no bridge post in the injected script");
  assert.ok(stampAt > postAt, "nodes are stamped before the request is known to have left the page");
  assert.match(AI, /if \(!posted\) return;/, "a failed post still spends the page budget");
});

check("only real captcha class tokens are skipped", () => {
  assert.match(RISK, /riskCls/, "the token-prefix guard is missing");
  assert.match(RISK, /nc\[_-\]/, "nc_ and nc- prefixes must both be recognised");
  assert.ok(
    !/cls\.indexOf\("nc_"\) > -1/.test(RISK),
    "the broad substring match that hid normal listing subtrees is back"
  );
});

const failed = results.filter(([s]) => s === "FAIL");
for (const [status, name] of results) console.log(`  ${status === "ok" ? "ok  " : "FAIL"} ${name}`);
console.log(`\n${results.length - failed.length}/${results.length} WebView translation handoff checks passed.`);
if (failed.length) process.exit(1);
