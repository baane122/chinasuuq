import { GlassPressable } from "@/components/ui/Glass";
import { ListingImage } from "@/components/product/ListingImage";
import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Alert,
  FlatList,
  ScrollView,
  Image,
  Animated,
  BackHandler,
  Platform,
} from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import {
  ArrowLeft,
  ExternalLink,
  Languages,
  MessageCircle,
  ShoppingCart,
  MoreHorizontal,
  X,
  ShieldAlert,
  RefreshCw,
  Home,
  CloudOff,
} from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { whatsappOrderLink } from "@/lib/utils";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import SmartProductForm, { type CapturedListing } from "@/components/marketplace/SmartProductForm";
import {
  useI18n,
  WEBVIEW_TRANSLATE_KEY,
  WEBVIEW_TRANSLATE_EXPLICIT_KEY,
} from "@/lib/i18n";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { useStaffStore } from "@/store/staff";
import { isStaffRole } from "@/lib/roles";
import {
  PRODUCT_CAPTURE_SCRIPT,
  LOGIN_WALL_SCRIPT,
  BLANK_PAGE_SCRIPT,
  HIDE_MARKET_NAV_SCRIPT,
  NAV_WATCH_SCRIPT,
} from "@/lib/webviewScripts";
import { CS_RUNTIME_SCRIPT } from "@/lib/webviewScripts.runtime";
import { AI_TRANSLATE_SCRIPT } from "@/lib/webviewScripts.ai";
import { usdPriceScript } from "@/lib/webviewUsd";
import {
  RISK_WATCH_SCRIPT,
  VISION_SNAPSHOT_SCRIPT,
} from "@/lib/webviewScripts.risk";
import { aiVisionScanListing } from "@/lib/aiVision";
import { captureRef } from "react-native-view-shot";
import { getNativeCookieManager, nativeCookiesLikelyAvailable } from "@/lib/nativeCookies";
import { useFx } from "@/lib/exchange";
import { BrowserMenu, type BrowserMenuKind } from "@/components/marketplace/BrowserMenu";
import { WebStore } from "@/components/marketplace/WebStore";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { getStaffMarketplace, type MarketplaceId } from "@/lib/staffMarketplaceCatalog";
import { detectProductLink } from "@/lib/productLink";
import { marketplaceBySlug, marketplaceEntry, registryFor } from "@/config/marketplaceRegistry";
import { getMarketplaceProducts } from "@/db";
import type { Product } from "@/types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { fetchMarketplaceSession, peekMarketplaceSession, syncMarketplaceSession, cookieInjectScript } from "@/lib/supabase";

// Brand colors + short marks for blocked-state logos
const PLATFORM_BRAND_COLOR: Record<string, string> = {
  "1688": "#FF5000",
  taobao: "#FF6A00",
  yiwugo: "#1A8CFF",
  chinagoods: "#E60012",
  dollarstore: "#FF5A0A",
};
const PLATFORM_MARK: Record<string, string> = {
  "1688": "1688",
  taobao: "TB",
  yiwugo: "YWG",
  chinagoods: "CG",
  dollarstore: "$1",
};

const TL_KEY = WEBVIEW_TRANSLATE_KEY;
const TIP_KEY = "chinasuuq-browser-tip-v1";
// Allocated once: an inline Set inside onShouldStartLoadWithRequest was rebuilt
// on every intercepted request, and the callback identity churn forced
// react-native-webview to re-subscribe its native listeners on every render.
const BLOCKED_APP_SCHEMES = new Set([
  "wireless1688", "tbopen", "openapp", "openapp.jdmobile",
  "alipay", "alipays", "aliopen", "taobao", "tmall", "jd",
  "weixin", "wechat", "snssdk", "sinaweibo",
]);
const NON_HTTP_SCHEMES = /^(intent|itms|itms-apps|market|fb|messenger|tg|mailto|tel):/i;

// ---- Cookie domain families (staff session sync) ----
// Derived from the staff-marketplace home URLs: the registrable domain is
// the family we keep cookies for (e.g. m.1688.com → 1688.com). Probe URLs
// are what we hand to the native cookie store — iOS/Android return the
// cookies that WOULD be sent to that URL (including httpOnly ones like
// 1688's `cookie2`, which document.cookie can never see).
function marketplaceCookieFamily(id: string): string {
  const home = getStaffMarketplace(id).homeUrl;
  const host = home.replace(/^https?:\/\//, "").split(/[/?#]/)[0];
  const labels = host.split(".");
  return labels.slice(-2).join(".");
}

function marketplaceCookieProbes(id: string): string[] {
  const family = marketplaceCookieFamily(id);
  const home = getStaffMarketplace(id).homeUrl;
  const homeOrigin = home.replace(/^((?:https?:)?\/\/[^/?#]+).*$/, "$1");
  const probes = new Set<string>([
    homeOrigin,
    `https://${family}`,
    `https://www.${family}`,
    `https://m.${family}`,
    `https://login.${family}`,
  ]);
  return Array.from(probes);
}

function cookieDomainInFamily(domain: string | undefined, family: string): boolean {
  const d = String(domain ?? "").toLowerCase().replace(/^\.+/, "");
  if (!d) return false;
  return d === family || d.endsWith("." + family);
}

// Restore the page's original text after AI translation ("show original").
// The AI layer (webviewScripts.ai.ts) stamps each translated node's parent
// with data-cs-orig (the original Chinese) + data-cs-tr="1" and runs its pass
// on the shared in-page scheduler — so restoring means: stop that task, undo
// every stamped node from its original, strip the marks, and reset the AI state
// so nothing keeps posting translation requests into a screen that shows zh.
// The pre-runtime window.__csAiTimer path is kept for the fallback timer.
const RESTORE_SCRIPT =
  "(function(){try{" +
  "if(window.__cs&&window.__cs.stop)window.__cs.stop('translate');" +
  // Without clearing the target, a later suite re-injection would silently
  // translate again after the customer chose "show original".
  "window.__CS_TL=null;" +
  "var s=window.__csAiTrState;" +
  "if(s){if(s.timer){clearTimeout(s.timer);s.timer=0;}}" +
  "if(window.__csAiTimer){clearTimeout(window.__csAiTimer);window.__csAiTimer=0;}" +
  "var els=document.querySelectorAll('[data-cs-orig]');" +
  "for(var i=0;i<els.length;i++){var p=els[i];" +
  "var orig=p.getAttribute('data-cs-orig');" +
  "for(var n=0;n<p.childNodes.length;n++){var c=p.childNodes[n];" +
  "if(c&&c.nodeType===3){c.nodeValue=orig;break;}}" +
  "p.removeAttribute('data-cs-tr');p.removeAttribute('data-cs-orig');}" +
  "var marked=document.querySelectorAll('[data-cs-tr=' + String.fromCharCode(34) + '1' + String.fromCharCode(34) + ']');" +
  "for(var m=0;m<marked.length;m++){marked[m].removeAttribute('data-cs-tr');}" +
  "if(s){s.target=null;s.installed=false;s.done={};s.pending={};s.results={};s.map={};s.requests=0;s.idle=0;s.inflight=0;s.wait=0;}" +
  "}catch(e){}})();true;";

export default function MarketplaceBrowser() {
  const params = useLocalSearchParams<{ marketplace: string; q?: string; link?: string }>();
  const store = marketplaceBySlug(params.marketplace);
  if (!store) return <Redirect href="/staff/marketplaces" />;
  const entry = marketplaceEntry(store.slug, typeof params.link === "string" ? params.link : undefined,
    typeof params.q === "string" ? params.q : undefined);
  if (Platform.OS === "web") return <WebStore id={store.slug} url={entry} />;
  return <NativeStore key={store.slug + entry} marketplace={store.slug} initialUrl={entry} />;
}

function NativeStore({ marketplace, initialUrl }: { marketplace: MarketplaceId; initialUrl: string }) {
  const [menu, setMenu] = useState<BrowserMenuKind>(null);
  const reduced = usePrefersReduceMotion();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, locale, loaded: localeLoaded } = useI18n();
  const cartCount = useCartStore((s) => s.items.length);
  const tt = (en: string, so: string) => (locale === "en" ? en : so);

  const meta = getStaffMarketplace(marketplace);
  // Currency the store actually prints. Only the 1$ Dollar Store uses dollars;
  // the registry is the single answer for that, and it decides whether a
  // captured price has to be converted to yuan before it enters the app.
  const usdNative = marketplaceBySlug(marketplace)?.currency === "USD";
  const authUser = useAuthStore((s) => s.user);
  // PERF: `entryUrl` is the ONLY value ever handed to source={{uri}}.
  // `url` is the location observed inside the page (NAV ping / navigation
  // state) and is for the UI and capture only. Feeding the observed URL back
  // into source caused react-native-webview to re-issue loadUrl() for the page
  // it was already displaying — so every SPA route change re-downloaded and
  // re-rendered the whole marketplace page. That reload was the single biggest
  // contributor to "the WebView is very slow".
  const [entryUrl, setEntryUrl] = useState(initialUrl);
  const [browserKey, setBrowserKey] = useState(0);
  const [url, setUrl] = useState(entryUrl);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [translateLang, setTranslateLang] = useState<null | string>(null); // null = original
  // The suite is injected with a 30-40ms delay. A state closure captured when
  // the timer was scheduled still had the OLD language if the preference read
  // or a language tap landed in that window, so the page kept the old target
  // until the next navigation. The ref is the value the delayed script reads.
  const translateLangRef = useRef<null | string>(translateLang);
  // Incremented whenever the target changes. An in-flight batch from the old
  // target must not paint its answer onto the new target's page.
  const translateGenRef = useRef(0);
  const webviewExplicitRef = useRef(false);
  const prefsReadyRef = useRef(false);

  useEffect(() => {
    translateLangRef.current = translateLang;
  }, [translateLang]);
  const [usdOn, setUsdOn] = useState(!usdNative); // ChinaSuuq selling point: prices in USD
  const { cnyPerUsd: fxRate } = useFx(); // live rate from the shared FX store
  const installedSuiteRef = useRef(false);
  const installedLangRef = useRef<null | string>(null);
  const installedUsdRef = useRef(false);
  const installedRateRef = useRef<number | null>(null);
  // PERF: a SPA route can re-arm the resident page scripts with ~200 bytes
  // when the installed language / USD rate still matches. A change to either
  // rebuilds the affected full script instead of leaving a stale overlay.
  const suiteMatchesCurrent = useCallback(
    () =>
      translateLangRef.current === installedLangRef.current &&
      usdOn === installedUsdRef.current &&
      (!usdOn || fxRate === installedRateRef.current),
    [usdOn, fxRate]
  );
  // Cached catalog rows carry a `price_usd_estimated` frozen at the moment they
  // were fetched (sometimes at the cold-start default). Everywhere the app shows
  // a dollar price it is re-derived from the yuan figure at the live rate, so a
  // rate change in Admin → Settings reaches every screen on the next render.
  const usdFromCny = useCallback(
    (priceCny: number, storedUsd: number) =>
      priceCny > 0 && fxRate > 0 ? priceCny / fxRate : storedUsd || 0,
    [fxRate]
  );
  const [currentListing, setCurrentListing] = useState<CapturedListing | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [loginWall, setLoginWall] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reviewListing, setReviewListing] = useState<CapturedListing | null>(null);
  const [sessionCookieScript, setSessionCookieScript] = useState(() =>
    // Seed from the in-memory session already read this app run. A WebView
    // applies injectedJavaScriptBeforeContentLoaded to the NEXT document, so
    // waiting on a round trip meant the second 1688 visit still rendered
    // logged-out; this one injects the shared login before first paint and
    // the network read below refreshes the value for whatever comes after.
    cookieInjectScript(peekMarketplaceSession(marketplace || "1688")?.cookies ?? "")
  );
  const [syncing, setSyncing] = useState(false);
  const [curatedProducts, setCuratedProducts] = useState<Product[]>([]);
  const [curatedLoading, setCuratedLoading] = useState(false);
  const [showCurated, setShowCurated] = useState(false);
  const [tipDismissed, setTipDismissed] = useState(true); // hidden until known
  const [punish, setPunish] = useState<{
    present: boolean;
    hard: boolean;
    /** true when a slider/verification frame is on screen and MUST be touched. */
    interactive: boolean;
  } | null>(null);
  // Mirror of `punish.interactive` for the injection path: while a slide
  // captcha is live, the mutating scripts (translate, USD overlay, capture,
  // nav cleanup) are withheld so nothing rewrites the DOM the risk engine is
  // fingerprinting, and no React layer may cover the widget.
  const riskActiveRef = useRef(false);
  const [aiScanning, setAiScanning] = useState(false);
  // Single write-path for captured listings: keeps the ref-mirror (used by
  // openCaptureForm's fast DOM path) in sync with the state.
  const applyListing = useCallback((listing: CapturedListing | null) => {
    currentListingRef.current = listing;
    setCurrentListing(listing);
  }, []);
  const visionSnapshotRef = useRef<any>(null);
  const visionResolveRef = useRef<((v: any) => void) | null>(null);
  const visionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ref-mirror of currentListing so the DOM-capture wait in openCaptureForm
  // sees the fresh value instead of a stale closure.
  const currentListingRef = useRef<CapturedListing | null>(null);
  const webRef = useRef<any>(null);
  // Last URL observed from inside the page (NAV) or a real navigation. Used
  // to (a) ignore duplicate NAV pings and (b) avoid feeding a URL back into
  // `source={{ uri }}` that the WebView is already showing (reload loop).
  const navUrlRef = useRef<string>(initialUrl);
  const captureLock = useRef(false);
  const pageGeneration = useRef(0);
  // Leading+trailing throttle for the NAV-triggered script suite re-injection:
  // fast SPA users can fire NAV every few hundred ms, and each ping used to
  // re-inject the whole suite (100ms after load + 60ms after every NAV =
  // injection storms). 800ms keeps the page responsive without re-scan churn.
  const navThrottleRef = useRef<{ last: number; timer: ReturnType<typeof setTimeout> | null }>({
    last: 0,
    timer: null,
  });
  // Delayed injections and capture polls used to survive a back navigation and
  // write into a detached WebView. One mounted flag + one timer registry closes
  // them all without changing each feature's own timing.
  const mountedRef = useRef(true);
  const pendingTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const scheduleWhenMounted = useCallback((fn: () => void, delay: number) => {
    const id = setTimeout(() => {
      if (mountedRef.current) fn();
    }, delay);
    pendingTimersRef.current.push(id);
    return id;
  }, []);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingTimersRef.current.forEach(clearTimeout);
      pendingTimersRef.current = [];
    };
  }, []);

  // ---- UX polish: Android hardware back = WebView back; progress bar ----
  const [progress, setProgress] = useState(0); // 0..1, 1 = done
  /** Last whole percent committed to state — see the onLoadProgress comment. */
  const progressStepRef = useRef(-1);
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canGoBack) {
        webRef.current?.goBack();
        return true; // consumed — stay inside the browser
      }
      return false; // let router pop back to markets list
    });
    return () => sub.remove();
  }, [canGoBack]));

  // Branded skeleton shimmer: gentle infinite opacity pulse while loading.
  // Gated on `loading` — it used to start on mount and loop for the whole life
  // of the screen, so an animation kept running under a customer who is already
  // reading the marketplace page (a steady stream of frames competing with the
  // WebView for the UI thread, and battery for nothing).
  const pulse = useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    if (!loading || reduced) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 700, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulse, loading, reduced]);

  // Restore translation pref + one-time tip state in ONE parallel read. The old
  // three sequential AsyncStorage round trips delayed the target while the
  // WebView was already loading; a fast marketplace then lost the race and
  // stayed Chinese. The first visit now follows the app locale instead of
  // forcing English on a Somali-speaking customer.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [s, tip, explicit] = await Promise.all([
          AsyncStorage.getItem(TL_KEY),
          AsyncStorage.getItem(TIP_KEY),
          AsyncStorage.getItem(WEBVIEW_TRANSLATE_EXPLICIT_KEY),
        ]);
        if (!alive) return;
        webviewExplicitRef.current = explicit === "1";
        prefsReadyRef.current = true;
        let stored: string | null = null;
        if (s !== null) {
          try {
            stored = JSON.parse(s);
          } catch {
            stored = "en";
          }
        }
        let resolved = stored ?? locale;
        if (!webviewExplicitRef.current && localeLoaded && resolved !== locale) {
          resolved = locale;
        }
        if (stored !== resolved) {
          AsyncStorage.setItem(TL_KEY, JSON.stringify(resolved)).catch(() => {});
        }
        setTranslateLang(resolved);
        translateLangRef.current = resolved;
        // If the full suite was injected before this preference resolved, push
        // translation into the resident document now instead of waiting for a
        // navigation. This is the race that made fast pages look untranslated.
        if (resolved && earlySuiteRef.current) {
          try {
            webRef.current?.injectJavaScript?.(
              "window.__CS_TL=" + JSON.stringify(resolved) + ";" + AI_TRANSLATE_SCRIPT
            );
            installedLangRef.current = resolved;
          } catch {
            // the onLoadEnd pass will catch it
          }
        }
        setTipDismissed(tip === "1");
      } catch (e) {
        // Losing the stored language preference is not fatal, but it must be
        // visible: "it keeps translating when I said original" is otherwise
        // impossible to tell apart from a broken toggle.
        console.warn("[marketplace] preferences read failed", e);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Fetch the shared marketplace SESSION (cookies only — no credentials in
  // the customer app anymore) and the curated fallback catalog on mount.
  //
  // PERF: these used to run one after the other and the curated list was
  // awaited before the WebView had its cookies, so the browser screen waited
  // on two round-trips. They now run concurrently, and the curated catalog —
  // only ever shown when a marketplace blocks the page — is fetched with a
  // delay so it can never compete with the marketplace's own first paint.
  useEffect(() => {
    let alive = true;
    const id = marketplace || "1688";
    (async () => {
      try {
        const res = await fetchMarketplaceSession(id);
        if (!alive) return;
        if (res.session?.cookies) {
          setSessionCookieScript(cookieInjectScript(res.session.cookies));
        } else if (!res.failed) {
          // The server answered "there is no shared login". That is an
          // authoritative answer, so the seeded value has to go — otherwise a
          // revoked session would keep browsing the marketplace as if it were
          // still active. A failed read keeps it (see fetchMarketplaceSession).
          setSessionCookieScript("");
        }
      } catch (e) {
        // fetchMarketplaceSession never throws; this stays as the belt for the
        // effect itself so a bug here cannot blank the browser screen.
        console.warn("[Marketplace] session fetch failed", e);
      }
    })();
    const deferred = setTimeout(() => {
      (async () => {
        try {
          setCuratedLoading(true);
          const products = await getMarketplaceProducts(id);
          if (alive) setCuratedProducts(products);
        } catch (e) {
          // Non-fatal: the curated overlay then shows its empty state and the
          // WebView keeps working.
          console.warn("[Marketplace] curated catalog failed", e);
        } finally {
          if (alive) setCuratedLoading(false);
        }
      })();
    }, 1200);
    return () => {
      alive = false;
      clearTimeout(deferred);
    };
  }, [marketplace]);

  // Staff gate for the "Sync session" header button. The role is already on
  // the signed-in user (store/auth.ts hydrates it from profiles at sign-in),
  // so this screen does not need its own query — the version that lived here
  // added a round-trip to every browser open and disagreed with the staff
  // store when the two fetches raced. Server-side authority stays RLS.
  const staffRole = useStaffStore((s) => s.role);
  const isStaff = isStaffRole(staffRole);

  // ---- Staff: read this WebView's native cookies and push them server-side.
  // httpOnly cookies (1688's `cookie2` etc.) are ONLY readable through the
  // native cookie store — never via document.cookie — which is why we use
  // @react-native-cookies/cookies. Loading it is only safe where the native
  // module is actually registered (see src/lib/nativeCookies.ts): the package
  // throws during module evaluation otherwise. Where it is absent the button is
  // not rendered at all.
  const syncSession = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const title = t("browser.syncSession");
    try {
      // Native cookie reads go through src/lib/nativeCookies.ts, which is the
      // only module that imports @react-native-cookies/cookies. That package
      // throws at module-evaluation time on iOS (invariant: RNCookieManagerIOS
      // not linked), which escapes a try/catch around the dynamic import — it
      // was crashing the whole screen. The helper confines the import to
      // Android and returns null everywhere else.
      const CookieManager = await getNativeCookieManager();

      if (!CookieManager) {
        // No native store here (iOS currently, or a build without the module).
        // Say so instead of silently doing nothing — a button that appears to
        // work and does not is worse than one that reports it is unavailable.
        console.log("[SyncSession] native cookie store unavailable on this platform");
        Alert.alert(title, t("browser.syncUnavailable"));
        return;
      }
      const id = marketplace || "1688";
      const family = marketplaceCookieFamily(id);
      const found: Record<string, string> = {};
      // Each native cookie read is independent, so they go out together. Awaited
      // one after another, a staff member tapped "Sync" and waited for up to five
      // bridge round trips on the slowest possible device. The results are still
      // merged in probe ORDER, so a name present on two domains resolves to the
      // same cookie it did before — parallel network, identical outcome.
      const jars = await Promise.all(
        marketplaceCookieProbes(id).map(async (probe) => {
          try {
            return await CookieManager.get(probe, false);
          } catch {
            // one probe failing (e.g. unsupported sub-API) must not kill the sync
            return null;
          }
        })
      );
      for (const jar of jars) {
        Object.entries<any>(jar ?? {}).forEach(([name, c]) => {
          // c is a Cookie object ({name, value, domain…}); fall back to string maps
          const value = typeof c === "string" ? c : c?.value;
          const domain = typeof c === "string" ? undefined : c?.domain;
          if (!value) return;
          if (domain && !cookieDomainInFamily(domain, family)) return;
          found[name] = value;
        });
      }
      const pairs = Object.keys(found).map((k) => `${k}=${found[k]}`);
      if (pairs.length === 0) {
        Alert.alert(
          title,
          tt(
            "No " + meta.name + " cookies found on this device yet. Sign in to " + meta.name + " inside this screen first, then sync.",
            "Ma jiraan cookies " + meta.name + " ah. Marka hore " + meta.name + " ka gal shaashaddan, kadib isku xir."
          )
        );
        return;
      }
      const res = await syncMarketplaceSession(id, pairs.join("; "));
      if (res.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert(
          title,
          tt(
            "Session synced — " + pairs.length + " cookies saved for " + meta.name + ".",
            "Fadhiga la isku xiray — " + pairs.length + " cookies ayaa la kaydiyay " + meta.name + "."
          )
        );
      } else {
        Alert.alert(
          title,
          tt(
            "Sync failed: " + (res.error || "unknown error"),
            "Isku xirku wuu fashilmay: " + (res.error || "khalad aan la aqoon")
          )
        );
      }
    } catch (e) {
      console.warn("[marketplace] syncSession threw", e);
      Alert.alert(
        title,
        tt(
          "Sync could not run: " + String((e as any)?.message ?? e),
          "Isku xirku ma shaqaynin: " + String((e as any)?.message ?? e)
        )
      );
    } finally {
      setSyncing(false);
    }
  }, [syncing, marketplace, meta.name, locale, t]);

  // Re-run per-page scripts after navigation completes (one bridge call).
  const runPerPageScripts = useCallback(
    (webview: any, delay = 0) => {
      const post = () => {
        try {
          // Read the target at injection time, not when this timer was armed.
          const lang = translateLangRef.current;
          // The shared in-page scheduler goes in FIRST and on every path: the
          // scripts below register their work with it instead of each owning a
          // setInterval/MutationObserver of their own. It is idempotent, so
          // re-injecting per navigation costs one `if` inside the page.
          //
          // A live slide-captcha is a page we must not restyle: the verification
          // widget owns its own DOM and rewriting its text breaks the slide
          // puzzle. But "do not restyle the widget" is NOT "do not convert
          // prices": login-walled marketplaces (Taobao especially) sit behind a
          // verification wall for the first seconds of every session, and the
          // old early-return meant those marketplaces silently showed raw ¥ and
          // Chinese until the wall cleared. So the DOM-safe subset still goes in:
          // the runtime, the watchers, and both the price overlay and the
          // translation task — each of which is scoped to text NODES and skips
          // anything inside a captcha/verification container (RISK_INSIDE_FN).
          if (riskActiveRef.current) {
            const riskParts: string[] = [CS_RUNTIME_SCRIPT, NAV_WATCH_SCRIPT, RISK_WATCH_SCRIPT];
            const riskUsd = usdOn ? usdPriceScript(fxRate) : "";
            if (riskUsd) {
              riskParts.push("window.__CS_RATE=" + fxRate + ";" + riskUsd);
            }
            if (lang) {
              riskParts.push(
                "window.__CS_TL=" + JSON.stringify(lang) + ";" + AI_TRANSLATE_SCRIPT
              );
            }
            webview?.injectJavaScript?.("(function(){" + riskParts.join(";") + "})();true;");
            // A risk-wall install still counts as a document suite: onLoadEnd
            // must not send the same subset again, and SPA routes re-arm only
            // the hooks this subset installed (the `&&` guards below).
            installedSuiteRef.current = true;
            installedLangRef.current = lang;
            installedUsdRef.current = !!riskUsd;
            installedRateRef.current = riskUsd ? fxRate : null;
            return;
          }
          const parts: string[] = [];
          parts.push(CS_RUNTIME_SCRIPT);
          // Route sentinel first: must be installed even if a later script
          // throws, so SPA page types keep getting the full suite.
          parts.push(NAV_WATCH_SCRIPT);
          // NOTE: the session cookie script is injected ONLY via
          // injectedJavaScriptBeforeContentLoaded — pushing it here too was a
          // double inject (document.cookie writes per cookie, twice per page).
          parts.push(LOGIN_WALL_SCRIPT);
          parts.push(BLANK_PAGE_SCRIPT);
          parts.push(RISK_WATCH_SCRIPT);
          parts.push(PRODUCT_CAPTURE_SCRIPT);
          parts.push(HIDE_MARKET_NAV_SCRIPT);
          // USD prices: ChinaSuuq selling point — never show RMB, but only while the
          // live rate is plausible; outside its band usdPriceScript() returns "" and
          // the page keeps the yuan prices it printed itself.
          const usdScript = usdOn ? usdPriceScript(fxRate) : "";
          if (usdScript) {
            parts.push("window.__CS_RATE=" + fxRate + ";" + usdScript);
          }
          // AI translation: only while the user actually has a target language.
          // translateLang === null means "show original" was chosen — forcing
          // "en" back in here used to silently undo that on every SPA route.
          if (lang) {
            parts.push("window.__CS_TL=" + JSON.stringify(lang) + ";" + AI_TRANSLATE_SCRIPT);
          }
          const combined = "(function(){" + parts.join(";") + "})();true;";
          webview?.injectJavaScript?.(combined);
          // Stamp only after the bridge accepted the string: onLoadEnd and a
          // fast SPA NAV must not re-send this 70KB payload for the same doc.
          installedSuiteRef.current = true;
          installedLangRef.current = lang;
          installedUsdRef.current = !!usdScript;
          installedRateRef.current = usdScript ? fxRate : null;
        } catch (e) {
          console.warn("[marketplace] forced capture inject failed", e);
        }
      };
      scheduleWhenMounted(post, delay);
    },
    [usdOn, fxRate, scheduleWhenMounted]
  );

  // Cheap SPA re-arm. The runtime, route sentinel, risk watcher and all four
  // mutating tasks are ALREADY resident in this document; a route change only
  // needs their per-href hooks. This is ~2KB instead of the 70KB full suite,
  // so a 1688 search-results page does not pay the bridge/DOM cost twice.
  const runRouteScripts = useCallback(
    (webview: any, delay = 0) => {
      const post = () => {
        const lang = translateLangRef.current;
        const parts: string[] = [];
        // These two are ~2KB together and must re-check each new route for a
        // login wall / blank page. They are static one-shot checks, not sweeps.
        parts.push(LOGIN_WALL_SCRIPT, BLANK_PAGE_SCRIPT);
        if (riskActiveRef.current) {
          // A live captcha still gets only the DOM-safe subset (same as the
          // full-suite risk branch): no capture/hide-nav mutations.
          if (usdOn) parts.push("window.__csUsdRun&&window.__csUsdRun();");
          if (lang) {
            parts.push("window.__CS_TL=" + JSON.stringify(lang) + ";window.__csAiTrRun&&window.__csAiTrRun();");
          }
        } else {
          parts.push(
            "window.__csCaptureRun&&window.__csCaptureRun();",
            "window.__csHideNavRun&&window.__csHideNavRun();"
          );
          if (usdOn) parts.push("window.__csUsdRun&&window.__csUsdRun();");
          else if (installedUsdRef.current) parts.push("window.__csUsdRestore&&window.__csUsdRestore();");
          if (lang) {
            parts.push("window.__CS_TL=" + JSON.stringify(lang) + ";window.__csAiTrRun&&window.__csAiTrRun();");
          } else if (installedLangRef.current) {
            parts.push(RESTORE_SCRIPT);
          }
        }
        try {
          webview?.injectJavaScript?.("(function(){" + parts.join(";") + "})();true;");
        } catch (e) {
          console.warn("[marketplace] route re-arm inject failed", e);
        }
      };
      scheduleWhenMounted(post, delay);
    },
    [usdOn, scheduleWhenMounted]
  );

  // NAV-ping-driven script run, throttled leading+trailing (~800ms). A same-
  // document route re-arms the residents; a language/USD change or a suite
  // that never installed falls back to the full payload.
  const runPerPageScriptsThrottled = useCallback(() => {
    const th = navThrottleRef.current;
    const now = Date.now();
    const wait = 800 - (now - th.last);
    const dispatch = (delay: number) => {
      th.last = Date.now();
      if (
        installedSuiteRef.current &&
        suiteMatchesCurrent()
      ) {
        runRouteScripts(webRef.current, delay);
      } else {
        runPerPageScripts(webRef.current, delay);
      }
    };
    if (wait <= 0) {
      if (th.timer) { clearTimeout(th.timer); th.timer = null; }
      dispatch(60);
    } else if (!th.timer) {
      th.timer = setTimeout(() => {
        th.timer = null;
        dispatch(0);
      }, wait);
    }
  }, [runPerPageScripts, runRouteScripts, suiteMatchesCurrent]);

  useEffect(() => {
    const th = navThrottleRef.current;
    return () => {
      if (th.timer) clearTimeout(th.timer);
    };
  }, []);

  // Listen for translation requests from WebView. The page script has already
  // stamped data-cs-orig/data-cs-tr on every requested node's parent and keeps
  // live node refs in window.__csAiTrState.map, keyed by TRIMMED original text.
  // All DOM application lives in the script (single source) — the app only
  // answers with window.__csApplyTranslations(originals, translated).
  //
  // PERF: requests are SERIALIZED through one queue instead of firing a request
  // per message. A product page posts several bursts while it mounts, and each
  // used to start its own network round-trip while the previous one was still in
  // flight — the extra calls and the bandwidth race are what made translation
  // arrive late. Whatever arrives while a batch is out gets merged into the next
  // single call. translate.ts is the only thing that talks to the network here
  // (Google's free endpoint, batched at 40, time-boxed, circuit-broken); the page
  // itself never fetches.
  const translateQueueRef = useRef<{ lang: string; texts: string[] }>({ lang: "", texts: [] });
  const translateBusyRef = useRef(false);
  // True once the per-page suite has been fired for THIS document. onLoadProgress
  // crosses 0.55 many times per load; the suite must run once per navigation,
  // and be re-armed by onLoadStart for the next one.
  const earlySuiteRef = useRef(false);
  // False once the screen unmounts: a batch that lands after navigation must
  // not inject into a WebView that is gone, and the queued texts are stale.
  const translateAliveRef = useRef(true);

  const applyToPage = useCallback((originals: string[], translated: string[], gen: number) => {
    if (!translateAliveRef.current || gen !== translateGenRef.current) return;
    try {
      webRef.current?.injectJavaScript?.(
        "window.__csApplyTranslations && window.__csApplyTranslations(" +
          JSON.stringify(originals) +
          "," +
          JSON.stringify(translated) +
          ");true;"
      );
    } catch (e) {
      console.warn("[CS] applyTranslations inject failed:", e);
    }
  }, []);

  const releaseToPage = useCallback((originals: string[], gen: number) => {
    if (!translateAliveRef.current || gen !== translateGenRef.current) return;
    try {
      webRef.current?.injectJavaScript?.(
        "window.__csTranslateFailed && window.__csTranslateFailed(" +
          JSON.stringify(originals) +
          ");true;"
      );
    } catch (e) {
      console.warn("[CS] translateFailed inject failed:", e);
    }
  }, []);

  const drainTranslateQueue = useCallback(async (): Promise<void> => {
    if (translateBusyRef.current) return;
    const queue = translateQueueRef.current;
    if (queue.texts.length === 0) return;
    const targetLang = queue.lang;
    const gen = translateGenRef.current;
    const originals = queue.texts;
    queue.texts = [];
    translateBusyRef.current = true;
    try {
      const { translateTextsDetailed } = await import("@/api/translate");
      const { map, failed } = await translateTextsDetailed(originals, targetLang);
      if (!translateAliveRef.current) return;
      // translateTextsDetailed keys by the TRIMMED source string — request with
      // the same key the page stamped so lookups can't miss on whitespace.
      // Partition BEFORE touching the page. Applying with every original made
      // __csApplyTranslations mark failed strings done and delete their pending
      // entries, so the following __csTranslateFailed call refunded nothing —
      // one blocked batch left those nodes Chinese for the whole page.
      const failedSet = new Set(failed);
      const answered = originals.filter((t) => !failedSet.has(t));
      const answeredTranslated = answered.map((t) => map[t] || t);
      applyToPage(answered, answeredTranslated, gen);
      // Un-stamp the strings the backend could not serve so the page retries
      // them (bounded) instead of leaving them Chinese forever.
      if (failed.length > 0) releaseToPage(failed, gen);
    } catch (error) {
      console.warn("[CS] Translation batch failed:", error);
      releaseToPage(originals, gen);
    } finally {
      translateBusyRef.current = false;
    }
    if (translateAliveRef.current && translateQueueRef.current.texts.length > 0) {
      await drainTranslateQueue();
    }
  }, [applyToPage, releaseToPage]);

  const handleTranslateRequest = useCallback(
    async (data: any) => {
      const texts = Array.isArray(data?.texts) ? data.texts : null;
      if (!texts || texts.length === 0) return;
      const targetLang = String(data?.targetLang || "en");
      // A request already queued on the bridge when the customer tapped "Show
      // original" must be dropped. Otherwise its answer re-arms the stopped
      // task and the page silently starts translating again.
      if (targetLang !== translateLangRef.current) return;
      const queue = translateQueueRef.current;
      // Language switched mid-flight: the page already restored originals and
      // reset its state, so anything queued for the old target is stale.
      if (queue.lang && queue.lang !== targetLang) {
        queue.texts = [];
        // A batch already on the wire for the old target must be discarded;
        // otherwise its answer lands on the page the new target just restored.
        translateGenRef.current += 1;
      }
      queue.lang = targetLang;
      for (const raw of texts) {
        const trimmed = String(raw ?? "").trim();
        if (!trimmed || queue.texts.includes(trimmed)) continue;
        if (queue.texts.length >= 200) break;
        queue.texts.push(trimmed);
      }
      await drainTranslateQueue();
    },
    [drainTranslateQueue]
  );

  // TEARDOWN. On unmount (back, tab switch, router.replace) stop the drain loop
  // and drop whatever is still queued: a batch that resolves after this screen
  // is gone must not inject into a detached WebView, and its texts are stale
  // for the next page. Inside the document, AI_TRANSLATE_SCRIPT registers its
  // own pagehide hook; RESTORE_SCRIPT retires the task for "show original".
  useEffect(() => {
    translateAliveRef.current = true;
    return () => {
      translateAliveRef.current = false;
      translateQueueRef.current = { lang: "", texts: [] };
    };
  }, []);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        let parsed: any = {};
        try {
          parsed = JSON.parse(event.nativeEvent.data);
        } catch (e) {
          return;
        }

        const { type, payload } = parsed;

        // Handle AI translation requests. The page posts a FLAT message
        // ({type, texts, targetLang}); accept both shapes so a future
        // payload-wrapped variant keeps working — reading only `payload`
        // is what silently dropped every request before.
        if (type === "TRANSLATE_REQUEST") {
          handleTranslateRequest({
            texts: parsed.texts ?? payload?.texts,
            targetLang: parsed.targetLang ?? payload?.targetLang,
          });
          return;
        }

        if (type === "NAV") {
          // SPA route change inside the same document (home → search results
          // → product detail without a reload). Mirror what onLoadStart does
          // for real navigations, then re-run the per-page suite (throttled)
          // so translation, USD prices, capture and risk detection behave
          // identically on every in-marketplace page type.
          const next = String(payload?.url || "");
          if (!next || navUrlRef.current === next) return;
          if (!/^https?:\/\//i.test(next)) return;
          pageGeneration.current++;
          navUrlRef.current = next;
          setUrl(next);
          setReviewListing(null);
          applyListing(null);
          setCaptureBusy(false);
          setShowCurated(false);
          runPerPageScriptsThrottled();
        } else if (type === "LOGIN_WALL") {
          if (meta.loginWalled && !loginWall) {
            setLoginWall(true);
            if (curatedProducts.length > 0) setShowCurated(true);
          }
        } else if (type === "BLANK") {
          if (meta.loginWalled) {
            setBlocked(true);
            if (curatedProducts.length > 0) setShowCurated(true);
          }
        } else if (type === "PUNISH") {
          // Live risk-wall state from RISK_WATCH_SCRIPT. `interactive` means a
          // slider or verification frame is on screen: the app must then show
          // NOTHING over the WebView and must stop mutating the page.
          const present = !!payload?.present;
          const interactive = !!payload?.interactive;
          const wasActive = riskActiveRef.current;
          riskActiveRef.current = present;
          setPunish(
            present
              ? { present: true, hard: !!payload?.hard, interactive }
              : null
          );
          // Wall just cleared → put translation / USD / capture back.
          if (wasActive && !present) {
            runPerPageScripts(webRef.current, 120);
          }
        } else if (type === "VISION_SCAN") {
          // Resolve the pending runAiScan promise with the DOM hints — without
          // this the scan always waited out the 1200ms timeout with null,
          // losing DOM hints, MOQ authority and the price-replaced-by-DOM path.
          const snap = payload || null;
          visionSnapshotRef.current = snap;
          if (visionResolveRef.current) {
            visionResolveRef.current(snap);
          }
        } else if (type === "CAPTURE") {
          setCaptureBusy(false);
          setBlocked(false);
          setShowCurated(false);
          const p = payload || {};
          if (p.url && p.url !== navUrlRef.current) return;
          const raw = Number(p.price) || 0;
          // The 1$ Dollar Store prints DOLLARS, yet every field downstream
          // (`listing.price` → price_cny, cart, order) is yuan, and the capture
          // script is currency-blind once its ¥ regex misses and the JSON blob
          // fallback supplies the number. Converting at this boundary keeps the
          // phone and the server (ai-vision / product-enrich apply the same
          // usd-native guard) in agreement: $5 becomes ¥33.40, and dividing that
          // back gives $5 — not the $0.75 an unconverted dollar figure would.
          const priceCny =
            usdNative && raw > 0
              ? Math.round(raw * fxRate * 100) / 100
              : raw;
          const idMatch = (p.url || "").match(/id[/=]([0-9]+)/);
          const numMatch = (p.url || "").match(/[0-9]{5,}/);
          const srcId = detectProductLink(p.url)?.sourceId || idMatch?.[1] || numMatch?.[0] || String(Date.now());
          applyListing({
            title: p.title || "Detected product",
            price: priceCny,
            image: p.image || "",
            url: p.url || url,
            brand: p.brand || "",
            platform: marketplace || "1688",
            sourceId: srcId,
            // The MOQ wording scraped off the page (PRODUCT_CAPTURE_SCRIPT).
            // Dropping it here is what left the review sheet blind to "10件起批".
            moqText: typeof p.moqText === "string" ? p.moqText : "",
          });
        }
      } catch (e) {
        console.warn("[marketplace] message handler failed", e);
      }
    },
    [marketplace, url, meta.loginWalled, loginWall, curatedProducts.length, applyListing, runPerPageScripts, runPerPageScriptsThrottled, handleTranslateRequest, fxRate, usdNative]
  );

  // ---- AI Vision scan: screenshot + DOM hints → structured listing ----------
  // PERF: snapshot and screenshot run in PARALLEL; upload downscaled.
  const runAiScan = useCallback(async () => {
    if (aiScanning) return;
    const generation = pageGeneration.current;
    setAiScanning(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      // 1+2. Grab DOM hints AND screenshot in PARALLEL (was sequential)
      const snapshotPromise: Promise<any> = new Promise((resolve) => {
        // Wrapper resolves ONCE and kills the fallback timer, so a real
        // VISION_SCAN reply arriving late can't be beaten by the timeout.
        const settle = (v: any) => {
          if (visionTimeoutRef.current) {
            clearTimeout(visionTimeoutRef.current);
            visionTimeoutRef.current = null;
          }
          visionResolveRef.current = null;
          resolve(v);
        };
        visionResolveRef.current = settle;
        visionSnapshotRef.current = null;
        try {
          webRef.current?.injectJavaScript(VISION_SNAPSHOT_SCRIPT);
        } catch {
          settle(null);
          return;
        }
        // hints normally arrive in <500ms; hard stop at 1200ms
        visionTimeoutRef.current = setTimeout(() => settle(null), 800);
      });
      const shotPromise = captureRef(webRef.current, {
        format: "jpg",
        quality: 0.35, // downscaled upload: 2-4x faster on mobile data
        result: "base64",
      }).catch(() => null);

      const [snapshot, shot] = await Promise.all([snapshotPromise, shotPromise]);
      if (!mountedRef.current || generation !== pageGeneration.current || navUrlRef.current !== url || riskActiveRef.current) return;
      const shotB64 = typeof shot === "string" ? shot : null;

      // 3. FAST PATH: if DOM hints already have title + price, skip the
      //    screenshot upload entirely — pure-text vision call (2-3s total).
      //    Screenshot only attached when hints are incomplete OR no MOQ
      //    evidence was scraped — the model reads MOQ off the image when the
      //    page text gave us nothing.
      const snapshotOk = snapshot && snapshot.title && Number(snapshot.price) > 0;
      const hasMoqEvidence = !!(snapshot && snapshot.moqText && snapshot.moqText.trim());
      const vision = await aiVisionScanListing({
        marketplace,
        screenshotBase64: snapshotOk && hasMoqEvidence ? null : shotB64,
        snapshot: snapshot
          ? {
              title: snapshot.title,
              price: snapshot.price,
              priceMax: snapshot.priceMax,
              moqText: snapshot.moqText,
              images: snapshot.images,
              url: snapshot.url || url,
            }
          : { url },
      });

      if (!mountedRef.current || generation !== pageGeneration.current || navUrlRef.current !== url) return;
      if (vision) {
        const idMatch = (vision.title + url).match(/([0-9]{5,})/);
        // DOM-scraped MOQ text is more trustworthy than anything the vision
        // model read off a compressed screenshot — prefer it.
        const domMoq = snapshot?.moqText || "";
        applyListing({
          title: vision.title,
          price: vision.price_cny,
          image: (snapshot?.images && snapshot.images[0]) || "",
          url: snapshot?.url || url,
          brand: vision.category || "",
          platform: marketplace || "1688",
          sourceId: detectProductLink(url)?.sourceId || idMatch?.[1] || "ai-" + Date.now(),
          moqText: domMoq || vision.moq_text || (vision.moq ? `${vision.moq}件起批` : ""),
          // AI-read variants (Color/Size/…) + category — SmartProductForm
          // renders these as tappable chips with a free-text fallback.
          aiVariants: vision.variants ?? [],
          aiCategory: vision.category ?? null,
        });
      } else {
        Alert.alert(
          tt("AI Scan", "AI Scan"),
          tt(
            "Couldn't read this page automatically. Open the product, scroll it into view, and try again — or add details manually.",
            "Lama akhriyin bogga si toos ah. Fur alaabta, muuji shaashadda, oo isku day mar kale."
          )
        );
      }
    } finally {
      setAiScanning(false);
    }
  }, [aiScanning, marketplace, url, tt]);

  // ---- Punish-page recovery -------------------------------------------------
  const goBack = useCallback(() => {
    if (canGoBack) webRef.current?.goBack();
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/markets");
  }, [canGoBack, router]);
  const reload = useCallback(() => {
    setPunish(null);
    setLoadError(null);
    // A reload is a fresh document: let the full suite back in, the watcher
    // re-declares the wall within 700ms if 1688 shows it again.
    riskActiveRef.current = false;
    webRef.current?.reload();
  }, []);
  /**
   * PERF: go to a marketplace URL. Never feed the OBSERVED location (`url`)
   * back into `source` — that feedback loop re-downloaded the page on every
   * SPA route change, and it was the single biggest contributor to "the
   * WebView is very slow".
   *
   * `entryUrl` is the one value handed to `source={{uri}}`, and react-native-
   * webview loads a changed `source` natively (both platforms skip a URI that
   * equals the view's current URL). So we set that and stop: an explicit
   * `loadUrl()` alongside it issued a SECOND load of the same document — the
   * heavy 1688 page fetched twice per in-app navigation.
   */
  const navigateTo = useCallback(
    (next: string) => {
      if (!next) return;
      setPunish(null);
      setLoadError(null);
      riskActiveRef.current = false;
      navUrlRef.current = next;
      setUrl(next);
      // A store home action after an in-page navigation can target the
      // original source. React otherwise drops that identical state update.
      if (next === entryUrl) setBrowserKey((key) => key + 1);
      else setEntryUrl(next);
    },
    [entryUrl]
  );
  const openExternal = useCallback(() => {
    Linking.openURL(navUrlRef.current || entryUrl).catch(() =>
      Alert.alert(tt("Error", "Khalad"), tt("Could not open this link.", "Lama furin kara bogga."))
    );
  }, [entryUrl, locale, tt]);

  // Stable identities matter: react-native-webview's native subscription effect
  // depends on these props. Inline arrows made it add/remove listeners on every
  // 1% progress render (up to ~100 times per heavy marketplace load).
  const handleNavigationStateChange = useCallback((nav: any) => {
    if (!/^https?:\/\//i.test(nav.url || "")) return;
    if (navUrlRef.current !== nav.url) setReviewListing(null);
    navUrlRef.current = nav.url;
    setUrl(nav.url);
    setCanGoBack(nav.canGoBack);
  }, []);

  const handleShouldStartLoad = useCallback((req: any) => {
    const u = String(req?.url || "");
    const scheme = u.split(":")[0]?.toLowerCase();
    if (BLOCKED_APP_SCHEMES.has(scheme)) return false;
    if (NON_HTTP_SCHEMES.test(u)) {
      Linking.openURL(u).catch(() => {});
      return false;
    }
    return (
      u.startsWith("http://") || u.startsWith("https://") || u.startsWith("chinasuuq://")
    );
  }, []);

  // ---- Language control (Translate to English / Somali / Original) ----
  // EN/SO go through the AI path (same as the auto-translated suite):
  // re-injecting AI_TRANSLATE_SCRIPT with a new window.__CS_TL makes the page
  // script itself restore the previous target's originals and re-translate.
  // The page NEVER fetches: it posts TRANSLATE_REQUEST and the app answers via
  // src/api/translate.ts, which resolves through Google's free endpoint (the
  // paid ai-translate edge function is no longer in this path). The old
  // self-contained Google TRANSLATE_SCRIPT is still gone — what made pages crawl
  // was its permanent 600ms interval and hanging in-page fetches, not the
  // endpoint, and that architecture has not come back.
  const applyLanguage = useCallback((next: string | null, explicit: boolean) => {
    // Retire anything already queued or on the wire for the previous target.
    // Without this, tapping English → Somali could paint the English answer
    // over the Somali page after the script restored the Chinese originals.
    translateGenRef.current += 1;
    translateQueueRef.current = { lang: "", texts: [] };
    translateLangRef.current = next;
    if (explicit) {
      webviewExplicitRef.current = true;
      AsyncStorage.setItem(WEBVIEW_TRANSLATE_EXPLICIT_KEY, "1").catch(() => {});
      AsyncStorage.setItem(TL_KEY, JSON.stringify(next)).catch((e) => {
        console.warn("[marketplace] could not persist language", e);
      });
    }
    setTranslateLang(next);
    const hadLanguage = installedLangRef.current;
    installedLangRef.current = next;
    if (webRef.current) {
      if (next) {
        // A language switch re-uses the resident pipeline; only a document that
        // was opened with "show original" needs the full script again.
        webRef.current.injectJavaScript(
          hadLanguage && installedSuiteRef.current
            ? "window.__CS_TL=" + JSON.stringify(next) + ";window.__csAiTrRun&&window.__csAiTrRun();true;"
            : "window.__CS_TL=" + JSON.stringify(next) + ";" + AI_TRANSLATE_SCRIPT
        );
      } else {
        webRef.current.injectJavaScript(RESTORE_SCRIPT);
      }
    }
  }, []);

  const setLanguage = useCallback(
    (next: string | null) => {
      Haptics.selectionAsync();
      applyLanguage(next, true);
    },
    [applyLanguage]
  );

  // Until the customer picks a language inside the marketplace, the page target
  // follows the app locale (including a locale restored after first paint).
  useEffect(() => {
    if (!localeLoaded || !prefsReadyRef.current || webviewExplicitRef.current) return;
    if (translateLangRef.current === locale) return;
    applyLanguage(locale, false);
  }, [localeLoaded, locale, applyLanguage]);

  const showLanguageMenu = () => { void Haptics.selectionAsync(); setMenu("language"); };
  const showOverflowMenu = () => { void Haptics.selectionAsync(); setMenu("actions"); };

  const dismissTip = useCallback(() => {
    setTipDismissed(true);
    AsyncStorage.setItem(TIP_KEY, "1").catch(() => {});
  }, []);

  const requestSourcing = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Linking.openURL(whatsappOrderLink("from " + meta.name + " (via ChinaSuuq)")).catch(() =>
      Alert.alert(tt("Error", "Khalad"), tt("WhatsApp is not available.", "WhatsApp lama heli karo."))
    );
  }, [meta.name, locale]);

  const dismissLoginWall = useCallback(() => setLoginWall(false), []);

  // Manual capture: bypass PRODUCT_CAPTURE_SCRIPT's run-once guard so the
  // user can always re-scrape the page they're looking at, even when the
  // auto-capture on page load already ran for this exact href.
  const tapCapture = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCaptureBusy(true);
    applyListing(null);
    const generation = pageGeneration.current;
    scheduleWhenMounted(() => {
      if (generation !== pageGeneration.current) return;
      try {
        webRef.current?.injectJavaScript?.(
          "try{window.__csCapForce=location.href;}catch(e){};" + PRODUCT_CAPTURE_SCRIPT
        );
      } catch (e) {
        console.warn("[marketplace] capture inject failed", e);
        setCaptureBusy(false);
      }
    }, 200);
  }, [scheduleWhenMounted, applyListing]);

  // Keep the displayed price and options stable while background scripts report new values.
  const localListing: CapturedListing = useMemo(
    () =>
      currentListing?.url === url ? currentListing : {
        title: "Detected product",
        price: 0,
        image: "",
        url,
        brand: "",
        platform: marketplace || "1688",
        // Identity of THIS capture, not of this render: a fresh Date.now() per
        // render is what re-seeded the form.
        sourceId: String(Date.now()),
        // Nothing has been scraped yet — the sheet then honestly says "no minimum found".
        moqText: "",
      },
    [currentListing, url, marketplace]
  );

  // Open the review sheet. Without a captured listing, run the product-capture
  // script first; if DOM capture yields nothing useful, AI Vision reads the
  // screen for any signed-in user (customer or staff). Guests never reach
  // here — the bar routes them to sign in first.
  const openCaptureForm = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (captureLock.current || !authUser || riskActiveRef.current) return;
    const generation = pageGeneration.current;
    const current = () => mountedRef.current && generation === pageGeneration.current &&
      navUrlRef.current === url && !riskActiveRef.current;
    const listingForPage = () => {
      const item = currentListingRef.current;
      return item?.url === url ? item : null;
    };
    const existing = listingForPage();
    if (existing && existing.price > 0) { setReviewListing(existing); return; }
    captureLock.current = true;
    try {
      tapCapture();
      for (let i = 0; i < 7; i++) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        if (!current()) return;
        if ((listingForPage()?.price ?? 0) > 0) return;
      }
      if (registryFor(url)?.slug === marketplace) await runAiScan();
    } catch (error) {
      console.warn("[marketplace] product scan unavailable", error);
    } finally {
      captureLock.current = false;
      if (mountedRef.current) setCaptureBusy(false);
      if (current()) setReviewListing(listingForPage() ?? localListing);
    }
  }, [url, marketplace, tapCapture, runAiScan, authUser, localListing]);

  const requestCheckout = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const label = (localListing.title || "Product") + (localListing.price > 0 ? " - CNY " + localListing.price : "");
    const productLink = detectProductLink(url);
    const source = meta.name + (productLink?.marketplaceId === marketplace ? " #" + productLink.sourceId : "");
    Linking.openURL(whatsappOrderLink(label + "\n" + source)).catch(() =>
      Alert.alert(tt("Error", "Khalad"), tt("WhatsApp is not available.", "WhatsApp lama heli karo."))
    );
  }, [localListing, tt, url, marketplace, meta.name]);

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.container} edges={["top"]}>
        {/* Clean header — back (WebView-history aware), marketplace identity, actions */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={goBack} accessibilityRole="button" accessibilityLabel={t("common.back")}
            style={styles.headerBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ArrowLeft size={20} color={COLORS.black} strokeWidth={2.2} />
          </TouchableOpacity>

          {/* Marketplace icon + title */}
          <View style={styles.headerTitleWrap}>
            <View style={styles.headerTitleRow}>
              <Image source={meta.icon} style={styles.headerIconWrap} resizeMode="contain" />
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>{meta.name}</Text>
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  {t("browser.shoppingThroughChinaSuuq")}
                </Text>
              </View>
            </View>
          </View>

          {/* 2 essential buttons: jump to market home + cart.
              The staff sync button is only rendered where native cookie reads
              can actually work. In Expo Go the native module does not exist, so
              the button used to be offered, tapped, and then fail — the correct
              behaviour is not to advertise a capability this build lacks. */}
          {isStaff && nativeCookiesLikelyAvailable() && (
            <TouchableOpacity
              onPress={() => { syncSession().catch(() => {}); }}
              style={styles.headerBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel={t("browser.syncSession")}
            >
              {syncing ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <RefreshCw size={17} color={COLORS.primary} strokeWidth={2.2} />
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            accessibilityRole="button" accessibilityLabel={meta.name + " " + t("nav.home")}
            onPress={() => {
              if (url !== meta.homeUrl) navigateTo(meta.homeUrl);
              else reload();
            }}
            style={styles.headerBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Home size={18} color={COLORS.gray600} strokeWidth={2} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button" accessibilityLabel={t("nav.cart") + " " + cartCount}
            onPress={() => router.push("/cart")}
            style={styles.headerBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <ShoppingCart size={18} color={COLORS.gray600} strokeWidth={2} />
            {cartCount > 0 && (
              <View style={styles.cartBadge}>
                <Text style={styles.cartBadgeText}>{cartCount > 9 ? "9+" : cartCount}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button" accessibilityLabel={tt("More options", "Doorashooyin kale")}
            onPress={showOverflowMenu}
            style={styles.headerBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MoreHorizontal size={18} color={COLORS.gray600} strokeWidth={2} />
          </TouchableOpacity>
        </View>

        {/* Slim loading progress bar */}
        {loading && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.max(progress * 100, 12)}%` }]} />
          </View>
        )}

        {/* Compact language control — hidden entirely when punish overlay active */}
        {!punish && (
        <View style={styles.langBar}>
          <TouchableOpacity
            accessibilityRole="button" onPress={showLanguageMenu}
            style={[styles.langPill, !!translateLang && styles.langPillActive]}
            activeOpacity={0.8}
          >
            <Languages size={14} color={translateLang ? COLORS.white : COLORS.primary} />
            <Text style={[styles.langPillText, !!translateLang && styles.langPillTextActive]}>
              {translateLang === "so" ? "Soomaali" : translateLang === "en" ? "English" : tt("Translate", "Turjun")}
            </Text>
            <Text style={[styles.langCaret, !!translateLang && styles.langPillTextActive]}>▾</Text>
          </TouchableOpacity>
          {!!translateLang && (
            <TouchableOpacity
              onPress={() => setLanguage(null)}
              style={styles.langReset}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.langResetText}>{t("browser.showOriginal")}</Text>
            </TouchableOpacity>
          )}
          {!usdNative && <TouchableOpacity
            accessibilityRole="switch" accessibilityState={{ checked: usdOn }}
            accessibilityLabel={tt("Show USD prices", "Ku muuji qiimaha doolar")}
            onPress={() => {
              Haptics.selectionAsync();
              const next = !usdOn;
              setUsdOn(next);
              try {
                if (next && installedUsdRef.current && installedRateRef.current === fxRate) {
                  // Same rate as the resident overlay: a 17KB re-inject would
                  // only hit the idempotency guard. Reset the live task.
                  webRef.current?.injectJavaScript("window.__csUsdRun&&window.__csUsdRun();true;");
                } else if (next) {
                  const usdScript = usdPriceScript(fxRate);
                  // "" = the rate is outside the plausible band: leave the page's
                  // own ¥ prices on screen instead of injecting a wrong rewrite.
                  if (usdScript) {
                    webRef.current?.injectJavaScript(
                      "window.__CS_RATE=" + fxRate + ";" + usdScript
                    );
                  }
                  installedUsdRef.current = !!usdScript;
                  installedRateRef.current = usdScript ? fxRate : null;
                } else {
                  webRef.current?.injectJavaScript("window.__csUsdRestore && window.__csUsdRestore(); true;");
                  installedUsdRef.current = false;
                  installedRateRef.current = null;
                }
              } catch (e) {
                console.warn("[marketplace] USD toggle failed", e);
              }
            }}
            style={[styles.usdPill, usdOn && styles.usdPillActive]}
            activeOpacity={0.8}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={[styles.usdPillText, usdOn && styles.usdPillTextActive]}>{usdOn ? "USD" : "CNY"}</Text>
          </TouchableOpacity>}
        </View>
        )}

        {/* Marketplace page gets the rest of the screen */}
        <View style={styles.webWrap} collapsable={false}>
          <WebView
            key={browserKey} ref={webRef}
            source={{ uri: entryUrl }}
            style={styles.web}
            onMessage={onMessage}
            onNavigationStateChange={handleNavigationStateChange}
            onLoadProgress={(e: any) => {
              const p = e.nativeEvent.progress;
              // onLoadProgress fires dozens of times per load, and every call used
              // to re-render this 2000-line screen. Only a visible step (1%)
              // is allowed through; the thresholds below need the exact value.
              const step = Math.round(p * 100);
              if (step !== progressStepRef.current) {
                progressStepRef.current = step;
                setProgress(p);
              }
              // The skeleton is an absolute-fill overlay, so revealing it only
              // at onLoadEnd meant watching a shimmer for 8-20 seconds over a
              // page that was already drawn — onLoadEnd fires when EVERY
              // subresource has settled, and 1688 pages carry Chinese CDNs, ads
              // and trackers that trickle in long after the content is readable.
              //
              // 0.6 is the point where the document has parsed and painted its
              // first layout: for these marketplaces the headline, first product
              // row and hero images are already on screen. Showing at 0.85 still
              // cost ~1-3s of staring at the skeleton on Somali mobile data
              // (trackers routinely stall between 0.6 and 0.85), and the screens
              // are heavy enough that this is the single biggest perceived-speed
              // win available. onLoadEnd stays the backstop for stalled pages.
              if (p >= 0.6) setLoading(false);
              // Kick the per-page suite (translate + USD overlay + chrome hide)
              // off the moment the document is interactive instead of waiting
              // for onLoadEnd. onLoadEnd waits for EVERY subresource — on 1688
              // that is routinely 8-20s — so translation used to start only
              // after the customer had already been staring at Chinese text.
              // The scripts are idempotent and the runtime scheduler coalesces
              // them, so firing once early is safe; onLoadEnd still runs as the
              // backstop for pages that never report 0.55.
              if (p >= 0.55) {
                if (!earlySuiteRef.current) {
                  earlySuiteRef.current = true;
                  if (webRef.current) runPerPageScripts(webRef.current, 40);
                }
              }
            }}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onLoadStart={() => {
              pageGeneration.current++;
              setProgress(0);
              setReviewListing(null);
              setShowCurated(false);
              setLoading(true);
              setLoadError(null);
              applyListing(null);
              setLoginWall(false);
              setBlocked(false);
              setCaptureBusy(false);
              setPunish(null);
              riskActiveRef.current = false;
              // Re-arm the early-suite guard: this is a NEW document. The old
              // document's hooks died with it, so the cheap route path must
              // not be used until the full suite is installed again.
              earlySuiteRef.current = false;
              installedSuiteRef.current = false;
              installedLangRef.current = null;
              installedUsdRef.current = false;
              installedRateRef.current = null;
              progressStepRef.current = -1;
            }}
            onLoadEnd={() => {
              // Fast path: hide loader immediately for perceived performance
              setLoading(false);
              // PERF: onLoadProgress 0.55 already installed the full suite on
              // every healthy page. onLoadEnd used to send the same 70KB again
              // after every last CDN tracker finished — pure duplication.
              // It stays as the fallback for pages that never report 0.55.
              if (webRef.current && !installedSuiteRef.current) {
                runPerPageScripts(webRef.current, 30);
              }
            }}
            onError={(e: any) => {
              setLoading(false);
              // Never leave the customer on a blank white page with a spinner
              // that stopped: name what failed and give a retry.
              const ne = e?.nativeEvent || {};
              const code = Number(ne.code) || 0;
              console.warn(
                `[marketplace:${marketplace ?? "?"}] load failed code=${code} ` +
                  `${String(ne.description || "").slice(0, 200)} url=${String(ne.url || ne.loadingURL || "")}`
              );
              // -2 / ERR_INTERNET_DISCONNECTED-ish and -1001 (iOS timeout) are
              // the two that actually happen on Somali mobile data.
              let msg = tt(
                "This marketplace page didn’t load.",
                "Boggan suuqa ma furmin."
              );
              if (code === -1 || code === -2 || code === -3 || code === -106 || code === -1001) {
                msg = tt(
                  "Connection problem — check your internet and try again.",
                  "Internetka ma jiro — hubi xiriirkaaga oo isku day mar kale."
                );
              } else if (code === -4 || code === -6 || code === -7 || code === -105 || code === -1009) {
                msg = tt(
                  "The marketplace server didn’t respond. It may be busy or blocking this visit.",
                  "Suuqa kama jawaabin. laga yaabee inuu mashquul yahay."
                );
              } else if (code === -12 || code === -1012 || code === -1022 || code === -2003) {
                msg = tt(
                  "This page needs a secure connection that failed. Try again or open it in the browser.",
                  "Boggan wuxuu u baahan yahay isku-xir amaan ah oo fashilmay."
                );
              }
              setLoadError(msg);
            }}
            startInLoadingState={false}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled
            // Session hygiene: keep 3rd-party cookies (login sessions persist
            // across visits) and present a stable device profile to risk engines.
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            // Device profile must MATCH the engine. This used to be a fixed
            // "Android 13; Pixel 7 / Chrome 120" string on every platform, so
            // on iPhone the UA said Android while navigator.platform, the
            // touch points, the GPU renderer and the vendor all said Apple —
            // and Alibaba's slide-captcha answered "验证失败 (error:WAMR4)"
            // before the handle could be dragged. An honest per-platform UA
            // gets the slider to validate; the Android string also drops the
            // default WebView's "; wv)" tell.
            userAgent={
              Platform.OS === "ios"
                ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1"
                : "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
            }
            setBuiltInZoomControls={false}
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            allowsInlineMediaPlayback
            allowsBackForwardNavigationGestures
            mixedContentMode="compatibility"
            // session cookies are set per-host via injectedJavaScriptBeforeContentLoaded
            injectedJavaScriptBeforeContentLoaded={sessionCookieScript || undefined}
            enableZoomControls={false}
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            overScrollMode="never"
            keyboardDisplayRequiresUserAction={false}
          />
          {loading && (
            <View style={styles.skeletonOverlay} pointerEvents="none">
              <Animated.View style={[styles.skeletonBody, { opacity: pulse }]}>
                <View style={styles.skeletonBrand}>
                  <View style={[styles.skeletonLogo, { backgroundColor: PLATFORM_BRAND_COLOR[marketplace ?? "1688"] || "#FF5000" }]}>
                    <Text style={styles.skeletonLogoText}>
                      {PLATFORM_MARK[marketplace ?? "1688"] || "CS"}
                    </Text>
                  </View>
                  <View style={styles.skeletonBrandText}>
                    <View style={[styles.skeletonLine, styles.skeletonLineBrand, { backgroundColor: (PLATFORM_BRAND_COLOR[marketplace ?? "1688"] || "#FF5000") + "2E" }]} />
                    <Text style={styles.skeletonName}>{meta.name}</Text>
                    <View style={[styles.skeletonLine, styles.skeletonLineSub, { backgroundColor: COLORS.border }]} />
                  </View>
                </View>
                <View style={[styles.skeletonImage, { backgroundColor: (PLATFORM_BRAND_COLOR[marketplace ?? "1688"] || "#FF5000") + "16" }]} />
                <View style={styles.skeletonTextBlock}>
                  <View style={[styles.skeletonLine, styles.skeletonLineWide, { backgroundColor: COLORS.border }]} />
                  <View style={[styles.skeletonLine, styles.skeletonLineMid, { backgroundColor: COLORS.border }]} />
                  <View style={[styles.skeletonLine, styles.skeletonLineShort, { backgroundColor: COLORS.border }]} />
                </View>
              </Animated.View>
            </View>
          )}

          {/* Branded blocked-state: curated catalog fallback */}
          {(blocked || showCurated) && (
            <View style={styles.blockedOverlay}>
              <TouchableOpacity
                onPress={() => { setBlocked(false); setShowCurated(false); }}
                style={styles.blockedClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={16} color={COLORS.gray500} />
              </TouchableOpacity>
              <View style={[styles.blockedLogo, { backgroundColor: PLATFORM_BRAND_COLOR[marketplace ?? "1688"] || "#FF5000" }]}>
                <Text style={styles.blockedLogoText}>
                  {PLATFORM_MARK[marketplace ?? "1688"] || "CS"}
                </Text>
              </View>
              <Text style={styles.blockedTitle}>
                {meta.name} {blocked ? tt("needs a sign-in", "waxay u baahan tahay galin") : tt("- curated picks", "- xulasho la doortay")}
              </Text>
              <Text style={styles.blockedBody}>
                {blocked
                  ? tt(
                      meta.name + " blocks in-app browsing for guests. Below are products from " + meta.name + " you can add to your cart right away.",
                      meta.name + " wuu xannaynayaa gelinta bogagga. Hoos waxaa jira alaabta " + meta.name + " ee aad hadda ku darsan karto gaadhigaaga."
                    )
                  : tt(
                      "Products sourced from " + meta.name + " - tap to view details and add to cart.",
                      "Alaabta laga soo qaaday " + meta.name + " - taabo si aad u arag faahfaahinta."
                    )}
              </Text>

              {curatedLoading ? (
                <View style={styles.curatedLoader}>
                  <ActivityIndicator size="small" color={COLORS.primary} />
                  <Text style={styles.curatedLoaderText}>{t("common.loading")}</Text>
                </View>
              ) : curatedProducts.length > 0 ? (
                <FlatList
                  data={curatedProducts}
                  keyExtractor={(item) => item.id}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.curatedList}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={styles.curatedCard}
                      activeOpacity={0.85}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        router.push({ pathname: "/product/[id]", params: { id: item.id } });
                      }}
                    >
                      <ListingImage product={item} style={styles.curatedImg}>
                        <View style={[styles.curatedImg, styles.curatedImgFallback]}>
                          <Text style={styles.curatedImgFallbackText}>{(item.title_english || item.title_somali || "").slice(0, 1)}</Text>
                        </View>
                      </ListingImage>
                      <Text style={styles.curatedName} numberOfLines={2}>{item.title_english}</Text>
                      <Text style={styles.curatedPrice}>{"$" + usdFromCny(Number(item.price_cny_min) || 0, Number(item.price_usd_estimated) || 0).toFixed(2)}</Text>
                    </TouchableOpacity>
                  )}
                />
              ) : (
                <Text style={styles.curatedEmpty}>
                  {tt("No curated products yet for", "Weli ma jiraan xulasho ugu")} {meta.name}.
                </Text>
              )}

              <View style={styles.blockedActions}>
                {blocked && (
                  <GlassPressable tone="primary" style={styles.blockedPrimaryBtn} onPress={openExternal}>
                    <ExternalLink size={18} color={COLORS.white} />
                    <Text style={styles.blockedPrimaryText}>{t("browser.signInToMarketplace")}</Text>
                  </GlassPressable>
                )}
                <GlassPressable style={styles.blockedSecondaryBtn} onPress={() => router.push("/(tabs)/home")}>
                  <ShoppingCart size={16} color={COLORS.primary} />
                  <Text style={styles.blockedSecondaryText}>{tt("Browse ChinaSuuq Deals", "Fiiri Qiimayasha ChinaSuuq")}</Text>
                </GlassPressable>
              </View>
              <Text style={styles.blockedHint}>
                {tt("Open a product page, then tap the action below to review it.", "Fur bogga alaabta, kadib taabo tallaabada hoose si aad u baarato.")}
              </Text>
            </View>
          )}

          {/* Punish / security-check recovery overlay */}
          {punish && !showCurated && punish.interactive && (
            // A slider is on screen: this pill must never eat the drag. Both
            // layers are pointerEvents="box-none", so only the button itself
            // takes touches, and it sits at the TOP of the web area.
            // box-none (not none): the pill and its text pass touches through to
            // the page underneath, while the "Browser" button stays tappable.
            <View style={styles.riskPillWrap} pointerEvents="box-none">
              <View style={styles.riskPill} pointerEvents="box-none">
                <ShieldAlert size={15} color={COLORS.white} />
                <Text style={styles.riskPillText} numberOfLines={2}>
                  {locale === "so"
                    ? `${meta.name} waxay rabtaa hubin — jiid slider-ka bogga`
                    : `${meta.name} needs a quick check — drag the slider on the page`}
                </Text>
                <TouchableOpacity
                  onPress={openExternal}
                  style={styles.riskPillBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <ExternalLink size={12} color={COLORS.white} />
                  <Text style={styles.riskPillBtnText}>{tt("Browser", "Browser")}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {punish && !showCurated && !punish.interactive && (
            <View style={styles.punishOverlay}>
              <ScrollView style={styles.punishCard} contentContainerStyle={styles.noticeContent}>
                <View style={styles.punishIconWrap}>
                  <ShieldAlert size={30} color={COLORS.primary} />
                </View>
                <Text style={styles.punishTitle}>
                  {tt("Quick security check", "Hubin degdeg ah")}
                </Text>
                <Text style={styles.punishBody}>
                  {tt(
                    "The marketplace flagged this visit and showed no slider to solve. Retry with your saved session, open it in the browser, or go back and pick another product.",
                    "Suqaddu way calaamadeysay booqashadan mana jirto slider la xaliyo. Isku day session-kaaga, fur browser-ka, ama dib ugu noqo."
                  )}
                </Text>
                <GlassPressable tone="primary" style={styles.punishPrimary} onPress={reload}>
                  <RefreshCw size={15} color={COLORS.black} />
                  <Text style={styles.punishPrimaryText}>
                    {tt("Retry this page", "Isku day mar kale")}
                  </Text>
                </GlassPressable>
                <TouchableOpacity style={styles.punishSecondary} onPress={openExternal} activeOpacity={0.7}>
                  <Text style={styles.punishSecondaryText}>{tt("Open in browser", "Fur browser-ka")}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.punishSecondary} onPress={goBack} activeOpacity={0.7}>
                  <Text style={styles.punishSecondaryText}>{tt("Go back", "Dib ugu noqo")}</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          )}

          {/* Hard load failure (no network, DNS, TLS, server down). Without
              this the screen stayed a blank white WebView forever. */}
          {loadError && !loading && !punish?.interactive && (
            <View style={styles.punishOverlay}>
              <ScrollView style={styles.punishCard} contentContainerStyle={styles.noticeContent}>
                <View style={styles.punishIconWrap}>
                  <CloudOff size={30} color={COLORS.primary} />
                </View>
                <Text style={styles.punishTitle}>
                  {tt("Page didn’t load", "Boggu ma furmin")}
                </Text>
                <Text style={styles.punishBody}>{loadError}</Text>
                <GlassPressable tone="primary" style={styles.punishPrimary} onPress={reload}>
                  <RefreshCw size={15} color={COLORS.black} />
                  <Text style={styles.punishPrimaryText}>
                    {tt("Try again", "Isku day mar kale")}
                  </Text>
                </GlassPressable>
                <TouchableOpacity
                  style={styles.punishSecondary}
                  onPress={() => navigateTo(meta.homeUrl)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.punishSecondaryText}>
                    {tt(`Go to ${meta.name} home`, `U gudbo ${meta.name} home`)}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.punishSecondary} onPress={openExternal} activeOpacity={0.7}>
                  <Text style={styles.punishSecondaryText}>{tt("Open in browser", "Fur browser-ka")}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.punishSecondary} onPress={goBack} activeOpacity={0.7}>
                  <Text style={styles.punishSecondaryText}>{tt("Go back", "Dib ugu noqo")}</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          )}

          {/* Login wall banner (Taobao / YiwuGo). Suppressed while a risk wall
              is up: this banner is a solid card over the web area and would
              cover the slider the user has to drag. */}
          {loginWall && !showCurated && !punish && (
            <View style={styles.loginBanner}>
              <View style={{ flex: 1 }}>
                <Text style={styles.loginBannerTitle}>
                  {tt("Login required on", "Galin loo baahan yahay")} {meta.name}
                </Text>
                <Text style={styles.loginBannerBody}>
                  {tt(
                    meta.name + " blocks embedded browsing for guests. Browse curated ChinaSuuq picks below, or open in your browser to sign in.",
                    meta.name + " wuu xannaynayaa bogagga. Fiiri xulashada ChinaSuuq hoose, ama fur biraawsarka si aad u galo."
                  )}
                </Text>
                <View style={styles.loginBannerBtns}>
                  <GlassPressable style={styles.bannerExternalBtn} onPress={openExternal}>
                    <ExternalLink size={14} color={COLORS.primary} />
                    <Text style={styles.bannerExternalText}>{tt("Open in browser", "Fur biraawsarka")}</Text>
                  </GlassPressable>
                  <GlassPressable tone="primary" style={styles.bannerDealsBtn} onPress={() => setShowCurated(true)}>
                    <Text style={styles.bannerDealsText}>{tt("Show Curated Picks", "Muuji Xulashada")}</Text>
                  </GlassPressable>
                </View>
              </View>
              <TouchableOpacity onPress={dismissLoginWall} style={styles.loginBannerClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <X size={16} color={COLORS.white} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Clean bottom bar — always two buttons, no distraction.
            Audience gating: guests get a "Sign in to add" affordance instead
            of the capture/Add-to-Cart entry (no anonymous sourcing); every
            signed-in user, customer or staff, gets DOM capture with AI Vision
            as the fallback. "Sync session" in the header stays staff-only. */}
        <View style={[styles.bottomBar, { paddingBottom: 12 + insets.bottom }]}>
          {authUser ? (
            <GlassPressable tone="primary" style={styles.btnPrimary} accessibilityRole="button" disabled={captureBusy || aiScanning || !!punish || !!loadError}
              accessibilityState={{ busy: captureBusy || aiScanning }} onPress={() => void openCaptureForm()}>
              <ShoppingCart size={18} color={COLORS.black} />
              <Text style={styles.btnPrimaryText}>
                {aiScanning || captureBusy
                  ? tt("Reading product…", "Alaab la akhriyo…")
                  : tt("Add to Cart", "Ku Dar Gaariga")}
              </Text>
            </GlassPressable>
          ) : (
            <GlassPressable tone="primary"
              style={styles.btnPrimary}
              onPress={() => {
                Haptics.selectionAsync();
                router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
              }}
            >
              <ShoppingCart size={18} color={COLORS.black} />
              <Text style={styles.btnPrimaryText}>
                {tt("Sign in to add", "Gal si aad u darto")}
              </Text>
            </GlassPressable>
          )}
          <GlassPressable tone="whatsapp" style={styles.btnWhats} onPress={requestCheckout}>
            <MessageCircle size={18} color={COLORS.black} />
            <Text style={styles.btnWhatsText}>{"WhatsApp"}</Text>
          </GlassPressable>
        </View>

        <BrowserMenu menu={menu} close={() => setMenu(null)} store={meta.name}
          language={translateLang} select={setLanguage} reload={reload} openExternal={openExternal} help={requestSourcing} />
        {/* Smart product form — opens when user taps Add to Cart */}
        <SmartProductForm
          visible={!!reviewListing}
          listing={reviewListing}
          onClose={() => setReviewListing(null)}
        />
      </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },

  // ---- Enhanced header ----
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerBtn: {
    width: 42,
    height: 44,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 2,
  },
  headerTitleWrap: {
    flex: 1,
    marginHorizontal: 6,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headerIconText: {
    fontSize: 12,
    fontWeight: "800",
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.black,
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 1,
  },
  cartBadge: {
    position: "absolute",
    top: 2,
    right: 0,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  cartBadgeText: {
    fontSize: 9,
    fontWeight: "700",
    color: COLORS.white,
  },

  // ---- Language control ----
  langBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: COLORS.warmWhite,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.softOrange,
    borderRadius: 14,
    paddingHorizontal: 10,
    minHeight: 36,
  },
  langPillActive: {
    backgroundColor: COLORS.primary,
  },
  langPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.primaryDark,
    marginLeft: 5,
  },
  langPillTextActive: {
    color: COLORS.white,
  },
  langCaret: {
    fontSize: 10,
    color: COLORS.primaryDark,
    marginLeft: 3,
  },
  langReset: {
    marginLeft: 10,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  langResetText: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.textSecondary,
    textDecorationLine: "underline",
  },

  // ---- WebView ----
  webWrap: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  web: { flex: 1 },

  // ---- Skeleton ----
  skeletonOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.warmWhite,
    alignItems: "center",
    justifyContent: "center",
  },
  skeletonBody: {
    width: "78%",
    alignItems: "center",
  },
  skeletonBrand: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    marginBottom: 18,
  },
  skeletonLogo: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  skeletonLogoText: {
    fontSize: 15,
    fontWeight: "800",
    color: COLORS.white,
  },
  skeletonBrandText: {
    marginLeft: 10,
  },
  skeletonLine: {
    height: 10,
    borderRadius: 5,
  },
  skeletonLineBrand: {
    width: 90,
    marginBottom: 6,
  },
  skeletonLineSub: {
    width: 60,
  },
  skeletonName: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.black,
    marginBottom: 6,
  },
  skeletonImage: {
    width: "100%",
    height: 190,
    borderRadius: 16,
    marginBottom: 16,
  },
  skeletonTextBlock: {
    width: "100%",
  },
  skeletonLineWide: { width: "100%", marginBottom: 8 },
  skeletonLineMid: { width: "72%", marginBottom: 8 },
  skeletonLineShort: { width: "45%" },

  // ---- Blocked overlay + curated ----
  blockedOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.warmWhite,
    paddingTop: 46,
    paddingHorizontal: 16,
  },
  blockedClose: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  blockedLogo: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 10,
  },
  blockedLogoText: {
    fontSize: 16,
    fontWeight: "800",
    color: COLORS.white,
  },
  blockedTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.black,
    textAlign: "center",
    marginBottom: 6,
  },
  blockedBody: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 12,
    lineHeight: 18,
  },
  curatedLoader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 24,
  },
  curatedLoaderText: {
    marginLeft: 8,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  curatedList: {
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  curatedCard: {
    width: 128,
    marginRight: 10,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  curatedImg: {
    width: "100%",
    height: 96,
    borderRadius: 8,
    backgroundColor: COLORS.gray100,
  },
  curatedImgFallback: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.softOrange,
  },
  curatedImgFallbackText: {
    fontSize: 26,
    fontWeight: "800",
    color: COLORS.primary,
  },
  curatedName: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.black,
    marginTop: 6,
    minHeight: 30,
  },
  curatedPrice: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.primaryDark,
    marginTop: 2,
  },
  curatedEmpty: {
    fontSize: 13,
    color: COLORS.textMuted,
    textAlign: "center",
    paddingVertical: 20,
  },
  blockedActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  blockedPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.primaryDark,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    gap: 6,
  },
  blockedPrimaryText: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.white,
  },
  blockedSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.softOrange,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    gap: 6,
  },
  blockedSecondaryText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.primaryDark,
  },
  blockedHint: {
    fontSize: 11,
    color: COLORS.textMuted,
    textAlign: "center",
    marginTop: 10,
  },

  // ---- Login wall banner ----
  loginBanner: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 12,
    flexDirection: "row",
    backgroundColor: COLORS.darkSurface,
    borderRadius: 14,
    padding: 12,
    alignItems: "flex-start",
  },
  loginBannerTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.white,
    marginBottom: 4,
  },
  loginBannerBody: {
    fontSize: 12,
    color: "#D4D4D4",
    lineHeight: 17,
    marginBottom: 8,
  },
  loginBannerBtns: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  bannerExternalBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: 9,
    paddingHorizontal: 10,
    minHeight: 44,
    gap: 5,
  },
  bannerExternalText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.black,
  },
  bannerDealsBtn: {
    justifyContent: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 9,
    paddingHorizontal: 10,
    minHeight: 44,
  },
  bannerDealsText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.black,
  },
  loginBannerClose: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#3A3A3A",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },

  // ---- Clean bottom bar ----
  bottomBar: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  btnPrimary: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    minHeight: 50, padding: 8,
    gap: 8,
  },
  btnPrimaryText: {
    flexShrink: 1, textAlign: "center", fontSize: 14, fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  btnWhats: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.whatsapp,
    borderRadius: 14,
    minHeight: 50, padding: 8,
    gap: 8,
  },
  btnWhatsText: {
    flexShrink: 1, textAlign: "center", fontSize: 14, fontFamily: FONTS.bold,
    color: COLORS.black,
  },

  // ---- Punish / security-check recovery overlay ----
  // Non-blocking pill used while a slide-captcha is on screen: pinned to the
  // top of the web area, transparent outside the pill itself.
  riskPillWrap: {
    position: "absolute",
    top: 8,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 12,
    zIndex: 40,
  },
  riskPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 420,
    backgroundColor: "rgba(17,17,17,0.82)",
    borderRadius: 999,
    paddingVertical: 7,
    paddingLeft: 12,
    paddingRight: 6,
  },
  riskPillText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.white,
    fontWeight: "600",
  },
  riskPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
  },
  riskPillBtnText: { fontSize: 11, fontWeight: "700", color: COLORS.white },

  punishOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(17,17,17,0.55)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    zIndex: 50,
  },
  punishCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: COLORS.white,
    borderRadius: 20,
    maxHeight: "100%",
    flexGrow: 0,
  },
  noticeContent: {
    padding: 22,
    alignItems: "center",
  },
  punishIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.primary + "14",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  punishTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: COLORS.black,
    marginBottom: 6,
  },
  punishBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: 16,
  },
  punishPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
    width: "100%",
    justifyContent: "center",
    marginBottom: 8,
  },
  punishPrimaryText: { flexShrink: 1, textAlign: "center", fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  punishSecondary: { minHeight: 44, justifyContent: "center", paddingVertical: 6, paddingHorizontal: 12 },
  punishSecondaryText: { fontSize: 13, color: COLORS.textSecondary },

  // ---- USD pill ----
  usdPill: {
    marginLeft: "auto",
    minWidth: 54,
    minHeight: 36,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 7,
  },
  usdPillActive: { backgroundColor: COLORS.primary },
  usdPillText: { fontSize: 12, fontWeight: "800", color: COLORS.primary },
  usdPillTextActive: { color: COLORS.white },

  // ---- Slim loading progress bar ----
  progressTrack: {
    height: 2.5,
    width: "100%",
    backgroundColor: COLORS.border,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: COLORS.primary,
    borderRadius: 2,
  },
});
