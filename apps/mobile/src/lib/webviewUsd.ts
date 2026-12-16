/**
 * USD_PRICE_SCRIPT v4 — rewrites CNY prices (¥xx) to USD ($x.xx) live inside
 * the marketplace WebView. ChinaSuuq's selling point: the customer never sees RMB.
 *
 * v3 hardening (after field reports of ¥ surviving on YiwuGo):
 *  - Handles: text nodes ("¥35 ~ ¥43"), split spans (<span>¥</span><span>35</span>),
 *    aria-label prices (1688 buy buttons), fullwidth ￥, fullwidth digits,
 *    "人民币" worded prices.
 *  - Guards: converted elements are tagged data-cs-usd and skipped, so repeated
 *    sweeps never compound; originals stored for instant restore.
 *  - Self-healing: re-attaches observer if the SPA replaces <body>; falls back
 *    to documentElement when body is missing at inject time.
 *  - Debug counter: window.__csUsdCount = number of conversions so far.
 *
 * v4 scheduling (the "WebView is very slow" fix):
 *  - The sweep no longer owns a 900ms setInterval plus its own
 *    MutationObserver. It registers with the shared runtime heartbeat
 *    (webviewScripts.runtime.ts) as the "usd" task, which coalesces every
 *    DOM mutation in the page into ONE observer and backs the sweep off
 *    exponentially while the page stays quiet.
 *  - Split-span matching rejects anything that cannot be a bare currency
 *    token before touching getBoundingClientRect/inSkip, so the sweep stops
 *    forcing layout on every element on 1688's search grid.
 *  - The standalone timer/observer below still exists for the case where the
 *    runtime was not injected (risk-wall pages, older suites).
 */
import { RISK_INSIDE_FN } from "./webviewScripts.risk";

/**
 * The overlay DIVIDES every on-page ¥ figure by this rate, so a bad rate is a
 * bad price. Only a CNY-per-USD figure inside this plausible band may drive the
 * rewrite — the same band the FX store accepts, with room for a real
 * revaluation — and the overlay is skipped outside it.
 */
export const CNY_PER_USD_FLOOR = 2;

export const CNY_PER_USD_CEILING = 20;

/** Fallback cadence when the shared runtime is not present. */
const SWEEP_INTERVAL_MS = 900;

export function isUsableCnyPerUsd(raw: unknown): boolean {
  const n = Number(raw);
  return Number.isFinite(n) && n >= CNY_PER_USD_FLOOR && n <= CNY_PER_USD_CEILING;
}

export function usdPriceScript(cnyPerUsd: number): string {
  // cnyPerUsd = CNY per 1 USD (the exchange_rates contract), passed in by the
  // caller from useFx(). Anything outside the plausible band is skipped below.
  const rate = Number(cnyPerUsd);
  // No usable rate → no overlay: the page keeps its own yuan prices instead of
  // dollars computed off a flipped or 0.0001 figure.
  if (!isUsableCnyPerUsd(rate)) return "";
  return `(function () {
  try {
    var RATE = ${rate};

    // Idempotency guard: the app re-injects this on every page load AND on
    // every SPA route change. When the page is already being rewritten at
    // THIS rate, a re-inject would only stack another sweep + five extra
    // setTimeout sweeps per navigation — the observer and interval below are
    // window-guarded and keep working regardless. __csUsdRestore() clears
    // these two flags, so a genuine reinstall (USD toggled back on, a new
    // rate from the FX store, or a fresh document) still runs in full.
    // Nothing about the conversion itself or where the rate comes from
    // changes here — only whether an already-active overlay re-initialises.
    if (window.__csUsdActive && window.__csUsdRate === RATE) return true;

    // A grouped figure is ONE price: "¥1,299" is 1299 yuan ($185.57 at 7), not
    // "1.299" and not "1,29" + a stray "9". Taobao/Tmall discount tiles and
    // ChinaGoods wholesale prices do print the separator, so without the group
    // clause the overlay showed four-figure products at eighteen cents.
    var CNY_RE = /[¥￥]\\s?([0-9０-９]+(?:,[0-9]{3})*(?:[.,][0-9０-９]{1,2})?)/g;
    /**
     * Worded / suffixed yuan — the shape YiwuGo and ChinaGoods actually print.
     * CNY_RE only fires on a leading ¥, so "35.00元", "价格：35.00" and
     * "RMB 35" were never converted: the marketplace looked like the exchange
     * rate was broken rather than the pattern being too narrow.
     *
     * Deliberately narrow, because these forms appear in lots of non-price
     * text (weights, sizes, counts, ids):
     *  - the number must be followed by 元 / 圆 / 块, or
     *  - it must be preceded by a price label (价格 / 售价 / 单价 / 批发价 /
     *    现价 / 原价 / 券后 / 到手价) with only a colon/￥ separator between,
     *  - or it must be preceded by the word CNY / RMB.
     * A bare number is NEVER converted — that is how you turn "500g" into "$71".
     */
    var CNY_SUFFIX_RE = /([0-9０-９]+(?:,[0-9]{3})*(?:[.,][0-9０-９]{1,2})?)\\s*(?:元|圆|块钱|块)/g;
    var CNY_LABEL_RE = /(?:(?:价格|售价|单价|批发价|现价|原价|券后价?|到手价|起批价|市场价)\\s*[:：]?\\s*)([0-9０-９]+(?:,[0-9]{3})*(?:[.,][0-9０-９]{1,2})?)/g;
    var CNY_CODE_RE = /(?:CNY|RMB)\\s*([0-9０-９]+(?:,[0-9]{3})*(?:[.,][0-9０-９]{1,2})?)/g;
    // Cheap head test for the split-span sweep: the element must START with a
    // currency sign (spaces allowed). Rejects the vast majority of <span>s on
    // the page before any normalisation or ancestor walk happens.
    var SYMBOL_HEAD = /^\\s*[¥￥]/;
    var FW = { "０":"0","１":"1","２":"2","３":"3","４":"4","５":"5","６":"6","７":"7","８":"8","９":"9" };
    var skipTags = new Set(["SCRIPT","STYLE","NOSCRIPT","INPUT","TEXTAREA","SELECT","CODE","PRE","IFRAME","SVG"]);

    function norm(s) {
      return s.replace(/[０-９]/g, function (c) { return FW[c] || c; });
    }
    function toUsd(num) {
      var s = norm(String(num));
      // Three shapes have to be told apart, and guessing wrong prices the item
      // wrong: "1,299.00" is one thousand… with a dot decimal; "1,299" is grouped
      // with no decimal; "43,5" is a European decimal comma (no group is ever
      // 1-2 digits). Anchored whole-string tests, no lookbehind (older Android
      // WebViews do not all support it).
      var grouped = /^([0-9]{1,3}(?:,[0-9]{3})+)(?:[.]([0-9]{1,2}))?$/.exec(s);
      if (grouped) s = grouped[1].replace(/,/g, "") + (grouped[2] ? "." + grouped[2] : "");
      else s = s.replace(",", ".");
      var v = parseFloat(s);
      if (isNaN(v) || v <= 0) return null;
      return "$" + (v / RATE).toFixed(2);
    }
    ${RISK_INSIDE_FN}

    function inSkip(el) {
      var p = el;
      while (p) {
        if (skipTags.has(p.tagName)) return true;
        if (__csInRisk(p)) return true;
        if (p.getAttribute && p.getAttribute("data-cs-usd") === "1") return true;
        p = p.parentElement;
      }
      return false;
    }

    function convertTextNode(node) {
      var t = node.nodeValue || "";
      var hasSymbol = t.indexOf("¥") !== -1 || t.indexOf("￥") !== -1;
      // Worded forms must be detected too, or YiwuGo/ChinaGoods prices survive.
      var hasWorded = !hasSymbol &&
        (/(?:元|圆|块)/.test(t) || /(?:CNY|RMB)/.test(t) ||
         /(?:价格|售价|单价|批发价|现价|原价|券后价?|到手价|起批价|市场价)/.test(t));
      if (!hasSymbol && !hasWorded) return;
      if (inSkip(node.parentElement)) return;
      var replaced = t;
      if (hasSymbol) {
        replaced = replaced.replace(CNY_RE, function (m, num) {
          var u = toUsd(num);
          return u != null ? u : m;
        });
      }
      // Suffixed yuan: "35.00元" → "$5.30" (the unit is consumed with the number,
      // because leaving "元" beside a dollar figure reads as a typo).
      replaced = replaced.replace(CNY_SUFFIX_RE, function (m, num) {
        var u = toUsd(num);
        return u != null ? u : m;
      });
      // Labelled price: "价格：35.00" → "价格：$5.30" (label kept, it is the
      // marketplace's own wording and removing it would look broken).
      replaced = replaced.replace(CNY_LABEL_RE, function (m, num) {
        var u = toUsd(num);
        return u != null ? m.replace(num, u) : m;
      });
      replaced = replaced.replace(CNY_CODE_RE, function (m, num) {
        var u = toUsd(num);
        return u != null ? m.replace(num, u) : m;
      });
      if (replaced !== t) {
        var par = node.parentElement;
        if (par) {
          par.setAttribute("data-cs-usd", "1");
          par.setAttribute("data-cs-usd-orig", t);
          // The parent may hold sibling spans too, so its textContent is NOT a
          // faithful restore: mark it and restore the tracked text nodes
          // instead (writing parent.textContent back wiped those siblings and
          // left mangled price text on the page).
          par.setAttribute("data-cs-usd-text", "1");
        }
        window.__csUsdTexts = window.__csUsdTexts || [];
        if (!node.__csUsdOrig) {
          node.__csUsdOrig = t;
          window.__csUsdTexts.push(node);
        }
        node.nodeValue = replaced;
        window.__csUsdCount = (window.__csUsdCount || 0) + 1;
      }
    }

    /** Drop references to text nodes the page has already discarded. */
    function pruneTexts() {
      var list = window.__csUsdTexts;
      if (!list || !list.length) return;
      var keep = [];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].isConnected !== false) keep.push(list[i]);
      }
      window.__csUsdTexts = keep;
    }

    /** Put every converted text node's original string back, in place. */
    function restoreTexts() {
      var texts = window.__csUsdTexts || [];
      for (var i = 0; i < texts.length; i++) {
        var tn = texts[i];
        if (tn && tn.__csUsdOrig != null) tn.nodeValue = tn.__csUsdOrig;
      }
      window.__csUsdTexts = [];
    }

    /**
     * Full restore. Element-level entries (split spans + aria labels) keep a
     * data-cs-usd-orig attribute; text-node conversions are restored from
     * __csUsdTexts instead, because writing parent.textContent back wiped
     * every sibling span inside that parent and left mangled price text.
     */
    function restoreAll() {
      var els = document.querySelectorAll("[data-cs-usd]");
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        var orig = el.getAttribute("data-cs-usd-orig");
        var isTextNode = el.getAttribute("data-cs-usd-text") === "1";
        if (orig != null && !isTextNode) {
          if (orig.indexOf("aria:") === 0) {
            el.setAttribute("aria-label", orig.slice(5));
          } else {
            el.textContent = orig;
            el.style.removeProperty("display");
          }
        }
        el.removeAttribute("data-cs-usd");
        el.removeAttribute("data-cs-usd-orig");
        el.removeAttribute("data-cs-usd-text");
      }
      restoreTexts();
      try { if (window.__cs && window.__cs.tasks && window.__cs.tasks["usd"]) window.__cs.tasks["usd"].stopped = true; } catch (e) {}
      if (window.__csUsdTimer) { clearInterval(window.__csUsdTimer); window.__csUsdTimer = null; }
      if (window.__csUsdMO) { window.__csUsdMO.disconnect(); window.__csUsdMO = null; }
      // Let the next inject re-install from scratch (the idempotency guard
      // above keys off these).
      window.__csUsdActive = false;
      window.__csUsdRate = null;
      window.__csUsdCount = 0;
    }

    // Split spans: <span>¥</span><span>35</span>,
    // ChinaGoods: <span>￥</span><div>35.9</div>. Handles:
    //  a) symbol element + following ELEMENT sibling starting with a number
    //  b) symbol element + following TEXT sibling starting with a number
    //  c) symbol-only element INSIDE a parent whose remaining text is numeric
    //
    // PERF: this used to read and normalise the textContent of EVERY
    // span/em/b/i/strong/font on a marketplace page (thousands of nodes) on
    // every sweep. A symbol-only element is at most 2-3 characters, so the
    // length/first-character guard below rejects ~99% of them before any
    // string work happens, with identical results.
    function convertSplitSpans() {
      var hits = 0;
      var syms = document.querySelectorAll("span,em,b,i,strong,font");
      for (var i = 0; i < syms.length; i++) {
        var el = syms[i];
        if (el.getAttribute("data-cs-usd") === "1") continue;
        // Cheap rejects first: no normalisation, no ancestor walk. A
        // symbol-only element is <= 3 chars and starts with the currency sign
        // (optional leading space), which is exactly the old condition.
        var raw = el.textContent;
        if (!raw || raw.length > 3) continue;
        if (!SYMBOL_HEAD.test(raw)) continue;
        var txt = norm(raw.trim());
        if (txt !== "¥" && txt !== "￥" && txt !== "¥." && !/^¥\\s?$/.test(txt)) continue;
        if (inSkip(el)) continue;
        var done = false;

        // (a) next ELEMENT sibling starting with a number
        var next = el.nextElementSibling;
        var hops = 0;
        while (next && hops < 2 && !done) {
          var nt = norm((next.textContent || "").trim());
          var m = nt.match(/^([0-9]+(?:,[0-9]{3})*(?:[.,][0-9]{1,2})?)/);
          if (m) {
            var u = toUsd(m[1]);
            if (u != null && nt.length <= 12) {
              el.setAttribute("data-cs-usd", "1");
              el.setAttribute("data-cs-usd-orig", el.textContent);
              next.setAttribute("data-cs-usd", "1");
              next.setAttribute("data-cs-usd-orig", next.textContent);
              el.textContent = u;
              next.textContent = "";
              next.style.setProperty("display", "none", "important");
              window.__csUsdCount = (window.__csUsdCount || 0) + 1;
              hits++;
              done = true;
            }
            break;
          }
          next = next.nextElementSibling;
          hops++;
        }

        // (b) next TEXT sibling starting with a number
        if (!done && el.parentElement) {
          var sib = el.nextSibling;
          var hops2 = 0;
          while (sib && hops2 < 3 && !done) {
            if (sib.nodeType === 3) {
              var tv = norm(sib.nodeValue || "");
              var tm = tv.match(/^\\s*([0-9]+(?:,[0-9]{3})*(?:[.,][0-9]{1,2})?)/);
              if (tm) {
                var u2 = toUsd(tm[1]);
                if (u2 != null) {
                  el.setAttribute("data-cs-usd", "1");
                  el.setAttribute("data-cs-usd-orig", el.textContent);
                  el.textContent = u2;
                  sib.nodeValue = tv.replace(/^\\s*[0-9]+(?:,[0-9]{3})*(?:[.,][0-9]{1,2})?/, "");
                  window.__csUsdCount = (window.__csUsdCount || 0) + 1;
                  hits++;
                  done = true;
                }
                break;
              }
              if (tv.trim().length > 0) break; // non-numeric text — stop
            }
            sib = sib.nextSibling;
            hops2++;
          }
        }

        // (c) symbol-only element inside parent with trailing number:
        //     <span><em>¥</em>35.9</span> handled by (b); here: <div>¥</div><div>35.9</div>
        //     covered by (a). Nothing more needed.
      }
      return hits;
    }

    // aria-label prices (1688: aria-label="立即购买折后￥605.4起")
    function convertAriaLabels() {
      var hits = 0;
      var labeled = document.querySelectorAll("[aria-label]");
      for (var i = 0; i < labeled.length; i++) {
        var el = labeled[i];
        if (el.getAttribute("data-cs-usd") === "1") continue;
        var orig = el.getAttribute("aria-label") || "";
        if (orig.indexOf("¥") === -1 && orig.indexOf("￥") === -1) continue;
        var rep = norm(orig).replace(CNY_RE, function (m, num) {
          var u = toUsd(num);
          return u != null ? u : m;
        });
        if (rep !== orig) {
          el.setAttribute("data-cs-usd", "1");
          el.setAttribute("data-cs-usd-orig", "aria:" + orig);
          el.setAttribute("aria-label", rep);
          window.__csUsdCount = (window.__csUsdCount || 0) + 1;
          hits++;
        }
      }
      return hits;
    }

    function walk(root) {
      if (!root) return 0;
      var walker;
      try {
        walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      } catch (e) { return 0; }
      var n;
      var batch = [];
      while ((n = walker.nextNode())) {
        var v = n.nodeValue || "";
        // NOTE: this prefilter must mirror convertTextNode's own gate. When it
        // only accepted ¥/￥, a worded price ("35.00元", "价格：88") never even
        // reached the converter, so widening the regexes alone would not have
        // fixed yiwugo/ChinaGoods.
        if (
          v.indexOf("¥") !== -1 || v.indexOf("￥") !== -1 ||
          /(?:元|圆|块)/.test(v) || /(?:CNY|RMB)/.test(v) ||
          /(?:价格|售价|单价|批发价|现价|原价|券后价?|到手价|起批价|市场价)/.test(v)
        ) batch.push(n);
        if (batch.length >= 600) break;
      }
      for (var i = 0; i < batch.length; i++) convertTextNode(batch[i]);
      return batch.length;
    }

    // One sweep, returning how much work it found so the runtime can back off
    // when the page has nothing left to convert.
    function sweep() {
      // Count ACTUAL conversions, not candidate nodes. A labelled price keeps
      // the word "价格" after conversion, so counting candidates made every
      // subsequent sweep look productive and the task never backed off.
      var before = window.__csUsdCount || 0;
      try {
        walk(document.body || document.documentElement);
        convertSplitSpans();
        convertAriaLabels();
        // A rendered-then-removed node leaves a dead entry behind; without this
        // the restore list grows for the life of the page and each sweep holds
        // references to discarded DOM.
        if (window.__csUsdTexts && window.__csUsdTexts.length > 200) pruneTexts();
      } catch (e) {}
      return Math.max(0, (window.__csUsdCount || 0) - before);
    }

    // PERF: a SPA route can re-arm the resident task with a ~50-byte hook
    // instead of shipping this 17KB script across the RN bridge again. The
    // rate is captured by this install; a changed FX rate still re-injects
    // the full script (the app tracks the installed rate).
    window.__csUsdRun = function () {
      try {
        if (!window.__csUsdActive || window.__csUsdRate !== RATE) return false;
        if (window.__cs) window.__cs.reset("usd");
        else sweep();
        return true;
      } catch (e) { return false; }
    };

    if (window.__cs) {
      // One immediate pass (the customer must see dollars, not yuan, on first
      // paint) plus one short follow-up for content that mounts right after,
      // then the shared runtime owns the cadence. Previously this script ran
      // its own 80ms MutationObserver AND a ${SWEEP_INTERVAL_MS} interval AND
      // five setTimeout sweeps — three independent full-document walks.
      sweep();
      setTimeout(sweep, 350);
      window.__cs.add("usd", {
        every: ${SWEEP_INTERVAL_MS}, maxEvery: 6000, idleStop: 8, watches: true,
        // Fresh lazy-loaded price rows must revive the sweeper; our own text
        // swaps are characterData-only and never wake it.
        wakeStopped: true,
        fn: sweep
      });
      window.__csUsdRestore = restoreAll;
      window.__csUsdRate = RATE;
      window.__csUsdActive = true;
      return true;
    }

    // Runtime absent (unexpected): keep the standalone interval + observer so
    // prices still convert rather than silently leaving yuan on screen.
    sweep();
    setTimeout(sweep, 150);
    setTimeout(sweep, 400);
    setTimeout(sweep, 1200);
    setTimeout(sweep, 2500);

    if (!window.__csUsdMO) {
      var pending = null;
      window.__csUsdMO = new MutationObserver(function () {
        if (pending) return;
        pending = setTimeout(function () { pending = null; sweep(); }, 80);
      });
    }
    function attachObserver() {
      var target = document.body || document.documentElement;
      if (!target) return false;
      try {
        window.__csUsdMO.disconnect();
      } catch (e) {}
      window.__csUsdMO.observe(target, { childList: true, subtree: true, characterData: true });
      window.__csUsdTarget = target;
      return true;
    }
    attachObserver();

    if (!window.__csUsdTimer) {
      window.__csUsdTimer = setInterval(function () {
        try {
          var cur = document.body || document.documentElement;
          if (cur && window.__csUsdTarget !== cur) attachObserver();
          sweep();
        } catch (e) {}
      }, ${SWEEP_INTERVAL_MS});
    }

    window.__csUsdRestore = restoreAll;
    window.__csUsdRate = RATE;
    window.__csUsdActive = true;
    return true;
  } catch (e) { return true; }
})(); true;`;
}
