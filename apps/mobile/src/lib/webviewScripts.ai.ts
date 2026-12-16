// In-page translation for the marketplace WebView.
//
// THIS SCRIPT NEVER TOUCHES THE NETWORK. It only owns the DOM half: find the
// Chinese, ask the RN app, apply the answer it hands back. All translation
// traffic is src/api/translate.ts in the app layer, which now resolves through
// Google's free endpoint instead of the paid ai-translate edge function. That
// separation is why the deleted-in-d75318c Google script is not being
// reintroduced: it fetched from inside the page on a permanent 600ms interval
// with hanging 5s requests, and that architecture is what made pages crawl.
//
// The script runs INSIDE the marketplace page and owns the whole pipeline:
//  1. collect() walks the DOM for Chinese text nodes, scored by viewport
//     position (visible first), and requestTranslation() STAMPS each node's
//     parent with data-cs-orig (the trimmed original) + data-cs-tr="1",
//     registers the live node refs in state.map, then posts a FLAT message
//     {type:"TRANSLATE_REQUEST", texts, targetLang} to the RN app.
//  2. ONE batch may be in flight at a time (state.inflight). A pass while a
//     batch is unanswered does nothing but count; after STALE_TICKS unanswered
//     passes the guard is released so a dropped answer cannot freeze the page.
//     The app translates the batch and injects ONLY
//     window.__csApplyTranslations(originals, translated) — the DOM swap
//     lives here (single source), not in the app layer.
//  3. On a target-language change the script restores the originals from
//     the stamped data-cs-orig attributes before re-translating.
//     The app's RESTORE_SCRIPT performs the same undo for "show original".
//
// The schedule loop STOPS by itself once the per-page text budget is spent
// (MAX_REQUESTS), the page goes quiet (IDLE_STOP consecutive empty passes), or
// the document is being torn down (pagehide clears the timer and retires the
// task) — it no longer ticks every 3s forever. Re-injection (page load / SPA
// NAV) revives it.

import { RISK_INSIDE_FN } from "./webviewScripts.risk";

export const AI_TRANSLATE_SCRIPT = `
(function () {
  // PERF: the whole pipeline is a named function so a SPA route change can
  // re-arm it with a ~60-byte hook instead of shipping this 17KB script over
  // the RN bridge again. install() still reads window.__CS_TL at call time,
  // so a language switch and a route change keep their existing semantics.
  function install() {
  // "Show original" is represented by a null target. Defaulting to English
  // here used to re-translate a page after the customer explicitly turned
  // translation off. The app always sets __CS_TL immediately before injecting.
  var TARGET = window.__CS_TL;
  if (!TARGET) return true;
  // 40, not 60: src/api/translate.ts batches at 40 (the cap the paid path used
  // too), so one pass here is exactly one request there. A 60-text pass cost
  // two sequential round trips for one page region.
  var GROUP_SIZE = 40;      // distinct texts posted per pass
  var MAX_REQUESTS = 120;   // hard text budget per page / target language
  var INTERVAL_MS = 600;    // burst cadence while the page still has new text
  var IDLE_STOP = 4;        // consecutive empty passes before the loop quits
  // An unanswered batch must not freeze the page, but releasing the one-in-flight
  // guard must also happen BEFORE IDLE_STOP quiet passes retire the task, or the
  // stale path can never run. 3 unanswered passes at the 600ms cadence (which
  // backs off to ~2.4s) is already several seconds of the app not answering.
  var STALE_TICKS = 3;      // unanswered passes after which the in-flight batch
                            // is abandoned (an app that died mid-batch must not
                            // stop the page translating the rest)

  if (typeof window.__csAiTrState === "undefined") {
    window.__csAiTrState = {
      requests: 0, done: {}, pending: {}, results: {}, map: {}, fails: {},
      target: null, installed: false, timer: 0, href: "", idle: 0,
      inflight: 0, wait: 0
    };
  }
  var state = window.__csAiTrState;
  var HREF = location.href;

  var skipTags = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "CODE", "PRE", "IFRAME", "SVG", "CANVAS", "META", "TITLE", "HEAD"]);
  var zhRe = /[\\u4e00-\\u9fff]/;

  ${RISK_INSIDE_FN}

  function shouldSkip(el) {
    // Start at el ITSELF (the text node's direct parent), not its parent. The
    // old "var p = el.parentElement" made the immediate parent invisible, so text
    // written directly inside a risk widget (a div id="nc_1_wrapper" holding the
    // slider label) or directly inside a <script> was still collected and
    // rewritten — the exact case the captcha fix and the skip-tag list exist for.
    // Matches inSkip() in webviewUsd.ts, which already walks from el.
    // (No backticks in this comment: it lives inside an injected template literal.)
    var p = el;
    while (p) {
      if (skipTags.has(p.tagName)) return true;
      // A slide-captcha / risk dialog must keep its own Chinese text and node
      // identity: rewriting it changes what the risk engine fingerprints and
      // has been observed to leave the verification widget unusable.
      if (__csInRisk(p)) return true;
      p = p.parentElement;
    }
    return false;
  }

  // Restore every node we ever translated, from its stamped original.
  function restoreOriginals() {
    var els = document.querySelectorAll('[data-cs-orig]');
    for (var ri = 0; ri < els.length; ri++) {
      var parent = els[ri];
      var orig = parent.getAttribute('data-cs-orig');
      for (var ni = 0; ni < parent.childNodes.length; ni++) {
        var cn = parent.childNodes[ni];
        if (cn && cn.nodeType === 3) {
          cn.nodeValue = orig;
          break;
        }
      }
      parent.removeAttribute('data-cs-orig');
      parent.removeAttribute('data-cs-tr');
    }
  }

  // Idempotency guard: same document + same target means the pipeline is
  // already running — never stack a second timer or re-scan the DOM.
  // A schedule that ended (budget spent / idle) is revived here, because
  // SPA content can keep mounting after the first pass went quiet.
  if (state.installed && state.target === TARGET && state.href === HREF) {
    if (window.__cs) {
      // Budget spent for this page+target: leave it stopped. Otherwise wake the
      // task, because SPA content keeps mounting after the first pass goes quiet.
      if (state.requests < MAX_REQUESTS) window.__cs.reset("translate");
    } else if (!state.timer && state.requests < MAX_REQUESTS) {
      state.timer = setTimeout(function () { state.timer = 0; tick(); }, 150);
      window.__csAiTimer = state.timer;
    }
    return true;
  }

  // Language switch: undo the previous target's translations first so the
  // new pass runs against the ORIGINAL Chinese, not a translation of one.
  if (state.target && state.target !== TARGET) restoreOriginals();

  // Fresh page (SPA route) or fresh target: fresh budget, single timer.
  if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
  if (window.__csAiTimer) { clearTimeout(window.__csAiTimer); }
  window.__csAiTimer = 0;
  if (window.__cs) window.__cs.reset("translate");
  if (state.href !== HREF || state.target !== TARGET) {
    state.requests = 0;
    state.idle = 0;
    state.inflight = 0;
    state.wait = 0;
    state.done = {};
    state.pending = {};
    state.results = {};
    state.map = {};
    state.fails = {};
  }
  state.target = TARGET;
  state.href = HREF;
  state.installed = true;

  // TEARDOWN. Registered once per document: a real navigation replaces the
  // document (so its timers die with it), but a soft unload must still retire
  // the task and clear the private timer chain instead of leaving it pending
  // against state that no longer has a page.
  if (!window.__csAiTeardown) {
    window.__csAiTeardown = true;
    try {
      window.addEventListener("pagehide", function () {
        try {
          if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
          if (window.__csAiTimer) { clearTimeout(window.__csAiTimer); window.__csAiTimer = 0; }
          if (window.__cs && window.__cs.stop) window.__cs.stop("translate");
        } catch (e) {}
      });
    } catch (e) {}
  }

  // Viewport-prioritised collection (scoring ported from the old Google
  // path): visible nodes get score 0, off-screen ones their distance —
  // the user sees the on-page text translated first.
  function collect() {
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var list = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var t = (node.nodeValue || "").trim();
        if (t.length < 2 || !zhRe.test(t)) return NodeFilter.FILTER_REJECT;
        if (shouldSkip(node.parentNode)) return NodeFilter.FILTER_REJECT;
        if (node.parentNode && node.parentNode.getAttribute &&
            node.parentNode.getAttribute("data-cs-tr") === "1") {
          // already requested/applied for this target; skip
          return NodeFilter.FILTER_REJECT;
        }
        // Chinese-char ratio: skip price/number strings & tiny fragments
        var zhCount = (t.match(/[\\u4e00-\\u9fff]/g) || []).length;
        var nonZh = t.replace(/[\\u4e00-\\u9fff]/g, "")
                     .replace(/[\\s\\d$.,%()!?。，、：；·/&'"—…\\-]/g, "");
        if (zhCount < 2 || nonZh.length > zhCount) return NodeFilter.FILTER_REJECT;
        var n = node.parentNode;
        var score = 1000;
        if (n && typeof n.getBoundingClientRect === "function") {
          try {
            var r = n.getBoundingClientRect();
            if (r && typeof r.top === "number" && r.top >= -50 && r.top < vh + 50) score = 0;
            else if (r) score = Math.max(0, (r.top || 0));
          } catch (_) {}
        }
        node.__csScore = score;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    // Keep the BEST candidates seen so far, not the first 200 in DOM order.
    // Long 1688 pages mount hundreds of hidden/template rows before the first
    // visible product: the old first-200-then-sort behaviour left the customer's
    // on-screen text Chinese for several passes. A bounded top-N keeps the
    // viewport priority real without letting the walk grow without limit.
    var KEEP = GROUP_SIZE * 3;
    var node;
    while ((node = walker.nextNode())) {
      if (list.length < KEEP) { list.push(node); continue; }
      var worst = 0;
      for (var li = 1; li < list.length; li++) {
        if ((list[li].__csScore || 0) > (list[worst].__csScore || 0)) worst = li;
      }
      if ((node.__csScore || 0) < (list[worst].__csScore || 0)) list[worst] = node;
    }
    list.sort(function (a, b) { return (a.__csScore || 0) - (b.__csScore || 0); });
    return list.slice(0, GROUP_SIZE);
  }

  // Stamp the parent and swap in a translation we already hold (a repeated
  // string that was answered for a different node) — free, no round-trip.
  function stampAndApply(parent, node, orig, out) {
    try {
      if (!parent.getAttribute("data-cs-orig")) parent.setAttribute("data-cs-orig", orig);
      parent.setAttribute("data-cs-tr", "1");
      node.nodeValue = out;
    } catch (e) {}
  }

  function requestTranslation(nodes) {
    if (state.requests >= MAX_REQUESTS) return;
    var texts = [];
    var refsByText = {};
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var t = (node.nodeValue || "").replace(/\\n/g, " ").trim();
      if (!t) continue;
      var parent = node.parentNode;
      if (!parent) continue;
      var known = state.results[t];
      if (known) { stampAndApply(parent, node, t, known); continue; }
      if (state.done[t]) continue;
      if (state.map[t] && state.pending[t]) {
        // A request for this exact string is already in flight — attach this
        // node to the same key so the single response covers every copy.
        state.map[t].push({ n: node, p: parent });
        parent.setAttribute("data-cs-tr", "1");
        if (!parent.getAttribute("data-cs-orig")) parent.setAttribute("data-cs-orig", t);
        continue;
      }
      // Duplicates inside THIS batch share one wire entry and one response.
      if (refsByText[t]) { refsByText[t].push({ n: node, p: parent }); continue; }
      refsByText[t] = [{ n: node, p: parent }];
      texts.push(t);
      if (state.requests + texts.length >= MAX_REQUESTS) break;
    }
    if (!texts.length) return;
    // POST FIRST. Stamping before the bridge was ready used to leave nodes with
    // data-cs-tr="1" and no request behind it: collect() then skipped them for
    // the rest of the page, which is why a page could stay Chinese after one
    // early tick. A failed post marks nothing and the next tick simply retries.
    var posted = false;
    try {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: "TRANSLATE_REQUEST",
          texts: texts,
          targetLang: TARGET
        }));
        posted = true;
      }
    } catch (e) {}
    if (!posted) return;
    for (var j = 0; j < texts.length; j++) {
      var key = texts[j];
      state.pending[key] = true;
      state.map[key] = refsByText[key] || [];
      for (var k = 0; k < state.map[key].length; k++) {
        var p = state.map[key][k].p;
        p.setAttribute("data-cs-orig", key);
        p.setAttribute("data-cs-tr", "1");
      }
    }
    state.requests += texts.length;
    // ONE batch in flight, and only for a batch that actually left the page:
    // the guard is cleared by the answer (__csApplyTranslations /
    // __csTranslateFailed) or by STALE_TICKS unanswered passes.
    state.inflight = 1;
    state.wait = 0;
  }

  // THE DOM SWAP (single source of truth). The app injects exactly:
  //   window.__csApplyTranslations(<originals json>, <translated json>);true;
  // keyed by TRIMMED original text — the same key the request was stamped
  // with, so there is no untrimmed/trimmed mismatch.
  window.__csApplyTranslations = function (originals, translated) {
    try {
      if (!originals || !originals.length) return true;
      // The batch we were waiting for has been answered: release the in-flight
      // guard and wake the schedule if the budget is still unspent.
      state.inflight = 0;
      state.wait = 0;
      // A late answer after "Show original" must not revive the retired task:
      // __CS_TL is cleared by RESTORE_SCRIPT, so this is the reliable signal.
      if (window.__cs && window.__CS_TL && state.requests < MAX_REQUESTS) {
        window.__cs.reset("translate");
      }
      for (var i = 0; i < originals.length; i++) {
        var key = String(originals[i] || "").trim();
        if (!key) continue;
        delete state.pending[key];
        state.done[key] = true;
        var out = translated && translated[i] != null ? String(translated[i]) : "";
        var refs = state.map[key];
        delete state.map[key];
        if (!out || out === key) continue; // untranslated (provider miss): keep zh
        state.results[key] = out;
        if (refs) {
          for (var r = 0; r < refs.length; r++) {
            try {
              var ref = refs[r];
              if (ref.n && ref.p && ref.n.parentNode === ref.p) ref.n.nodeValue = out;
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
    return true;
  };

  // FAILURE PATH. Without this a failed batch left every one of its strings
  // flagged pending forever: the parent kept data-cs-tr="1" (so collect()
  // rejected it), the budget was already spent, and that text stayed Chinese
  // for the rest of the page's life. The app calls this with the same
  // originals array it was asked to translate when the request errored:
  //   window.__csTranslateFailed(<originals json>);true;
  // Nodes are un-stamped (their Chinese was never replaced, so nothing to
  // restore) and the budget is refunded, up to MAX_FAILS per string.
  var MAX_FAILS = 3;
  window.__csTranslateFailed = function (originals) {
    try {
      if (!originals || !originals.length) return true;
      state.inflight = 0;
      state.wait = 0;
      var revived = false;
      for (var i = 0; i < originals.length; i++) {
        var key = String(originals[i] || "").trim();
        if (!key || !state.pending[key]) continue;
        delete state.pending[key];
        var refs = state.map[key];
        delete state.map[key];
        state.fails[key] = (state.fails[key] || 0) + 1;
        if (state.fails[key] >= MAX_FAILS) {
          // Give up on this string; leave it visible in Chinese.
          state.done[key] = true;
          continue;
        }
        state.requests = Math.max(0, state.requests - 1);
        if (refs) {
          for (var r = 0; r < refs.length; r++) {
            try {
              var p = refs[r] && refs[r].p;
              if (p && p.removeAttribute) {
                p.removeAttribute("data-cs-tr");
                if (p.getAttribute("data-cs-orig") === key) p.removeAttribute("data-cs-orig");
              }
            } catch (e) {}
          }
        }
        revived = true;
      }
      if (revived && window.__CS_TL && state.requests < MAX_REQUESTS) {
        if (window.__cs) window.__cs.reset("translate");
        else if (!state.timer) {
          state.timer = setTimeout(function () { state.timer = 0; tick(); }, 800);
          window.__csAiTimer = state.timer;
        }
      }
    } catch (e) {}
    return true;
  };
  // IDLE_STOP consecutive ticks ends the loop. Driven by the shared runtime
  // heartbeat when present — this script used to own a 700ms setTimeout chain
  // that kept re-walking the whole document on top of the three other private
  // timers the page was already running.
  function tick() {
    if (state.requests >= MAX_REQUESTS) return 0;
    // ONE in-flight batch. A pass while a batch is unanswered only counts; it
    // does not scan the DOM and does not post, so a slow endpoint can never
    // stack requests behind each other. STALE_TICKS unanswered passes mean the
    // answer is never coming (the app unmounted, the message was dropped) and
    // the page must not stay frozen with half its text untranslated.
    if (state.inflight) {
      state.wait++;
      if (state.wait < STALE_TICKS) return 0;
      state.inflight = 0;
      state.wait = 0;
    }
    var nodes = collect();
    if (nodes.length > 0) {
      state.idle = 0;
      requestTranslation(nodes);
      return nodes.length;
    }
    state.idle++;
    return 0;
  }
  if (window.__cs) {
    // idleStop lets the runtime retire this task once the page has been quiet
    // for IDLE_STOP passes (or the budget is spent); window.__cs.reset
    // ("translate") on every re-injection revives it for late-mounted SPA
    // content — instead of a timer chain that never ended.
    window.__cs.add("translate", {
      every: INTERVAL_MS, maxEvery: 3000, firstDelay: 150, watches: true,
      // Lazy-loaded product text must revive the task after it retired; the
      // runtime still limits that revival to one wake per base cadence and
      // ignores our own characterData swaps.
      wakeStopped: true,
      idleStop: IDLE_STOP,
      fn: function () {
        if (state.requests >= MAX_REQUESTS) { state.idle = IDLE_STOP; return 0; }
        return tick();
      }
    });
    return true;
  }
  function loop() {
    state.timer = 0;
    var work = tick();
    if (state.requests >= MAX_REQUESTS) return;
    if (state.idle >= IDLE_STOP && work === 0) return;
    state.timer = setTimeout(loop, INTERVAL_MS);
    window.__csAiTimer = state.timer;
  }
  if (!state.timer) {
    state.timer = setTimeout(loop, 150);
    window.__csAiTimer = state.timer;
  }
  return true;
  }

  // Cheap route re-arm. The app sets window.__CS_TL before calling this.
  // A fresh href is picked up from location.href inside install(), and the
  // idempotency guard there keeps a same-page call a no-op.
  window.__csAiTrRun = function () { return install(); };
  return install();
})();
true;
`;
