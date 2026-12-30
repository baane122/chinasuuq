import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  FlatList,
  useWindowDimensions,
  StyleSheet,
  Keyboard,
  Modal,
  Pressable,
  ActivityIndicator,
} from "react-native";
import {
  X,
  Check,
  Sparkles,
  ArrowUpDown,
  RefreshCw,
  ChevronDown,
  Shapes,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  Star,
  TrendingUp,
} from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useFocusEffect, useGlobalSearchParams, useLocalSearchParams, useRouter, useSegments } from "expo-router";
import * as Haptics from "expo-haptics";
import { getProductsResult } from "@/db";
import { categoryIllustration } from "@/components/home/categoryIllustration";
import { BrowseRow, browseRows, type BrowseItem } from "@/components/home/BrowseRow";
import { pickIndex } from "@/components/home/SavedPicks";
import { getFxSync, useFx } from "@/lib/exchange";
import { listingOptions, marketQuantity, MAX_MARKET_QUANTITY } from "@/lib/listingCart";
import { createListingLogin, type PendingListing } from "@/lib/pendingListing";
import { useCartStore } from "@/store/cart";
import { GlassPressable } from "@/components/ui/Glass";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { categoryLabel, productInCategory } from "@/api/categories";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";
import { Image } from "expo-image";
import { aiRankProducts } from "@/lib/ai";
import { SafeAreaView } from "react-native-safe-area-context";
import { SearchStudio, looksLikeLink } from "@/components/home/SearchStudio";
import { isMarket, names, type Selection } from "@/components/home/SearchMarkets";
import { apiConfigured } from "@/lib/marketApi";
import type { Product } from "@/types";

const EMPTY_SEARCH_IMG = require("../../assets/screens/empty_search.webp");

const renderSearchRow = ({ item }: { item: BrowseItem[] }) => <BrowseRow items={item} search />;
const rowKey = (row: BrowseItem[]) => row[0].id;
type SortKey = "relevance" | "price-asc" | "price-desc" | "rating" | "sales";

const SORTS: { key: SortKey; en: string; so: string; Icon: typeof ArrowUpDown }[] = [
  { key: "relevance", Icon: ArrowUpDown, en: "Relevance", so: "Ku habboon" },
  { key: "price-asc", Icon: ArrowUpNarrowWide, en: "Price: low to high", so: "Qiimaha ugu hooseeya" },
  { key: "price-desc", Icon: ArrowDownWideNarrow, en: "Price: high to low", so: "Qiimaha ugu sarreeya" },
  { key: "rating", Icon: Star, en: "Top rated", so: "Qiimeynta ugu sarreysa" },
  { key: "sales", Icon: TrendingUp, en: "Best selling", so: "Ugu iibka badan" },
];

function normalize(text: string): string {
  return text.toLowerCase().trim();
}

// A product row's searchable text only changes when the row object changes,
// so the lowercased target is built once per row (WeakMap keyed by identity)
// instead of three template-string concats + a toLowerCase per keystroke per
// product across the whole 200-item catalog.
const matchTargetCache = new WeakMap<Product, string>();

function matchTarget(p: Product): string {
  let target = matchTargetCache.get(p);
  if (target === undefined) {
    target = [p.title_english, p.title_original, p.title_somali].filter(Boolean).join(" ").toLowerCase();
    matchTargetCache.set(p, target);
  }
  return target;
}

// Prefer a direct title hit over a broad category hit. For example, a search
// for "bag" should put handbags ahead of sandals in the Shoes & Bags category.
function titleScore(title: string, tokens: string[]) {
  if (tokens.length === 0) return 0;
  return tokens.every(token => title.includes(token) ||
    (/^[a-z]{3,}s$/.test(token) && !token.endsWith("ss") && title.includes(token.slice(0,-1)))) ? 1 : 0;
}

/**
 * Search sits between the customer and the buy button and had no boundary of
 * its own: one product row the grid could not render (a null title, a bad
 * image) used to take the whole app to the root fallback. Wrapping the
 * component covers every render path — skeleton, no-results, results — without
 * changing any of them.
 */
export default function SearchScreen() {
  const account = useAuthStore(state => state.user?.id ?? "guest");
  const initialized = useAuthStore(state => state.initialized);
  // Honour cold-start links once auth hydrates. An account change later should
  // drop the entire active search, including the route's original product URL.
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    if (initialized && owner === null) setOwner(account);
  }, [account, initialized, owner]);

  return (
    <RouteErrorBoundary>
      <SearchScreenContent key={account} useRouteDefaults={owner === null || owner === account} />
      <ListingLoginReview />
    </RouteErrorBoundary>
  );
}

// Keep only the product explicitly chosen before login across the account-keyed
// search reset. The new account still has to confirm the add.
function ListingLoginReview() {
  const router = useRouter();
  const section = useSegments()[0];
  const { resume } = useGlobalSearchParams<{ resume?: string }>();
  const account = useAuthStore(s => s.user?.id);
  const so = useI18n().locale === "so";
  const [intent, setIntent] = useState<PendingListing | null>(null);
  const [failed, setFailed] = useState(false);
  const [bridge] = useState(() => createListingLogin(() => {
    const s = useAuthStore.getState();
    return s.initialized && !s.user && !s.session && !s.loading;
  }, () => setIntent(null)));

  useEffect(() => {
    const unsubscribe = useAuthStore.subscribe((next, prev) => {
      if (next.user?.id === prev.user?.id) return;
      bridge.accountChanged(prev.user?.id, next.user?.id);
      setIntent(null);
    });
    return () => { unsubscribe(); bridge.dispose(); };
  }, [bridge]);
  useEffect(() => {
    if (section !== "search" && !(section === "(auth)" && resume === "1")) {
      bridge.clear();
      setIntent(null);
    }
  }, [bridge, section, resume]);
  useFocusEffect(useCallback(() => {
    const pending = bridge.focus(useAuthStore.getState().user?.id);
    if (pending) Keyboard.dismiss();
    setIntent(pending);
    setFailed(false);
    return () => { bridge.blur(); setIntent(null); };
  }, [bridge]));

  if (!intent || account !== intent.account) return null;
  const { product, quantity } = intent;
  const cancel = () => { bridge.clear(); setIntent(null); };
  const confirm = () => {
    const auth = useAuthStore.getState();
    if (!auth.user || auth.user.accountActive === false || auth.session?.user.id !== auth.user.id) {
      cancel();
      return;
    }
    if (!bridge.confirm(intent, auth.user.id)) return;
    const options = listingOptions(product);
    const current = () => useCartStore.getState().items.find(line =>
      line.product.id === product.id && line.product.marketplace === product.marketplace &&
      Object.keys(line.selected_options ?? {}).length === Object.keys(options).length &&
      Object.entries(options).every(([key, value]) => line.selected_options?.[key] === value))?.quantity ?? 0;
    const expected = current() + quantity;
    if (expected <= MAX_MARKET_QUANTITY) {
      useCartStore.getState().addItem(product, quantity, options, { exchange_rate: getFxSync().cnyPerUsd });
      if (current() === expected) {
        setIntent(null);
        router.push("/cart");
        return;
      }
    }
    setFailed(true);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={cancel}>
      <View style={styles.sortBackdrop}>
        <SafeAreaView edges={["bottom"]} style={styles.sortPanel}>
          <ScrollView>
            <Text accessibilityRole="header" style={styles.resultText}>
              {so ? "Ku dar dambiishaada?" : "Add to your cart?"}
            </Text>
            <Text style={styles.loginProduct}>
              {(so && product.title_somali) || product.title_english || product.title_original}
              {"\n"}{product.marketplace === "alibaba" ? "Alibaba.com" : product.marketplace} · {quantity} {marketQuantity(product).unit}
            </Text>
            {failed ? (
              <Text accessibilityLiveRegion="polite" style={styles.failureText}>
                {so ? "Alaabta lama darin. Hubi tirada dambiishaada." : "Item not added. Check the quantity in your cart."}
              </Text>
            ) : (
              <GlassPressable accessibilityRole="button" tone="primary" style={styles.sortOption} onPress={confirm}>
                <Text style={styles.sortOptionText}>{so ? "Ku dar dambiisha" : "Add to cart"}</Text>
              </GlassPressable>
            )}
            <GlassPressable accessibilityRole="button" style={styles.sortOption} onPress={cancel}>
              <Text style={styles.sortOptionText}>{so ? "Xir" : "Close"}</Text>
            </GlassPressable>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SearchScreenContent({ useRouteDefaults }: { useRouteDefaults: boolean }) {
  const route = useLocalSearchParams<{ marketplace?: string; q?: string; photo?: string; mode?: string; category?: string; tab?: string }>();
  const params = useRouteDefaults ? route : {};
  const { locale } = useI18n();
  const somali = locale === "so";
  const l = (en: string, so: string) => (somali ? so : en);
  const searchText = typeof params.q === "string" ? params.q : "";
  const initialMode = params.photo === "1" || params.mode === "image" ? "image"
    : params.mode === "link" || looksLikeLink(searchText) ? "link" : "keyword";
  const initialMarket = isMarket(params.marketplace) ? params.marketplace : "auto";
  const initialCategory = typeof params.category === "string" ? params.category : "all";
  const reduced = usePrefersReduceMotion();
  const { width, fontScale } = useWindowDimensions();

  const [query, setQuery] = useState(searchText);
  // Filtering (and therefore list re-layout) follows the settled query, not
  // every keystroke: while the customer is typing, the visible results only
  // recompute once input pauses for 250ms. No Supabase/DB fetch happens per
  // keystroke at all — getProductsResult() runs once and serves the local
  // cache — so this debounce is about JS-thread smoothness while typing.
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [marketplaceFilter, setMarketplaceFilter] = useState<Selection>(initialMarket);
  const [category, setCategory] = useState(initialCategory);
  const [sort, setSort] = useState<SortKey>("relevance");
  const [panel, setPanel] = useState<"category" | "sort" | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  // An unreadable catalogue is NOT an empty shop. Without this the customer
  // whose request failed saw "No products found / Try adjusting your search",
  // so they retype the query instead of retrying and conclude the store has no
  // stock. Separate flag, separate screen, separate button.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    getProductsResult(reloadTick > 0)
      .then(({ products: rows, source }) => {
        if (!active) return;
        setProducts(rows);
        setLoadFailed(source === "unavailable");
      })
      .catch(() => {
        if (!active) return;
        setProducts([]);
        setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  useEffect(() => { setMarketplaceFilter(initialMarket); }, [initialMarket]);
  useEffect(() => { setCategory(initialCategory); }, [initialCategory]);
  useEffect(() => { setQuery(searchText); }, [searchText]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(id);
  }, [query]);

  // Category links can carry a table ID, a derived ID, or a suggestion slug.
  // Preserve this selection when the customer switches markets and back.
  const { cnyPerUsd } = useFx();
  const browse = useBrowseCategories(products);
  const categoryFilter = browse.groups.get(category) ?? category;
  const selectedCat = category === "all" ? undefined : browse.categories.find(c => c.id === categoryFilter)
    ?? browse.categories.find(c => c.keys.includes(categoryFilter.replace(/-/g, " ")));
  const allSelected = marketplaceFilter === "auto";
  const hasFilters = !allSelected || !!selectedCat;
  const clearFilters = () => {
    setCategory("all");
    setMarketplaceFilter("auto");
  };

  // Split the settled query into tokens once; the filter then only does
  // string.includes per product instead of re-splitting the query per product.
  const queryTokens = useMemo(
    () => normalize(debouncedQuery).split(/\s+/).filter(Boolean),
    [debouncedQuery]
  );

  const catalogIndex = useMemo(() => products.map(product => {
    const title = matchTarget(product);
    const group = browse.categories.find(cat => productInCategory(product, cat));
    const terms = [title, product.category, group?.nameEn, group?.nameSo].filter(Boolean).join(" ").toLowerCase();
    return { product, title, terms };
  }), [products, browse.categories]);

  // Keep the same keyword and category when offering matches from other markets.
  const catalogueMatches = useMemo(() => catalogIndex.filter(({ product, terms }) =>
    (!selectedCat || productInCategory(product, selectedCat)) &&
    queryTokens.every(token => terms.includes(token))
  ), [catalogIndex, queryTokens, selectedCat]);

  const filteredProducts = useMemo(() => {
    const list = catalogueMatches.filter(({ product }) => allSelected || product.marketplace === marketplaceFilter);
    if (sort === "relevance") {
      if (queryTokens.length) {
        list.sort((a, b) => titleScore(b.title, queryTokens) - titleScore(a.title, queryTokens));
      }
      return list.map(row => row.product);
    }
    const ordered = list.map(row => row.product);
    const price = (product: Product) => product.price_cny_min > 0 && cnyPerUsd > 0
      ? product.price_cny_min / cnyPerUsd : product.price_usd_estimated;
    ordered.sort((a, b) => {
      // Unquoted products have no comparable price. Keep them last on both sorts.
      if (sort === "price-asc" || sort === "price-desc") {
        if (!(price(a) > 0)) return price(b) > 0 ? 1 : 0;
        if (!(price(b) > 0)) return -1;
      }
      switch (sort) {
        case "price-asc":
          return price(a) - price(b);
        case "price-desc":
          return price(b) - price(a);
        case "rating":
          return b.supplier_rating - a.supplier_rating;
        case "sales":
          return b.sales_count - a.sales_count;
        default:
          return 0;
      }
    });
    return ordered;
  }, [catalogueMatches, queryTokens, marketplaceFilter, allSelected, sort, cnyPerUsd]);

  // Device picks are available even when the inventory endpoint is offline.
  // Keep a deliberate tab choice stable as the customer refines their query.
  const matchingPicks = useMemo(() => {
    const ids = new Set(pickIndex.search(debouncedQuery).map(item => item.id));
    const matches = browse.picks.filter(p => ids.has(p.id) && (!selectedCat || browse.groups.get(p.slug) === selectedCat.id));
    if (!queryTokens.length) return matches;
    const score = (p: (typeof matches)[number]) => titleScore(normalize(p.title + " " + p.titleSo), queryTokens);
    // For local suggestions, keep direct title hits ahead of broad category
    // matches (e.g. shoes sharing a category with bags).
    if (!allSelected) {
      const direct = matches.filter(p => score(p) > 0);
      if (direct.length) return direct;
    }
    return matches.sort((a, b) => score(b) - score(a));
  }, [browse, debouncedQuery, queryTokens, selectedCat, allSelected]);
  // While a live supplier search is pending, keep local suggestions available
  // and distinguish them from that supplier's listings.
  const liveSelection = !allSelected && marketplaceFilter !== "yiwugo" && !!query.trim();
  const ideaFallback = liveSelection && !filteredProducts.length && !!matchingPicks.length;
  const catalogPicks = useMemo(() => allSelected || ideaFallback ? matchingPicks : [], [allSelected, matchingPicks, ideaFallback]);
  const resultCount = filteredProducts.length + catalogPicks.length;
  const onlyIdeas = !filteredProducts.length && !!catalogPicks.length;
  const offerOtherMatches = !allSelected && !resultCount && (catalogueMatches.length > 0 || matchingPicks.length > 0);
  const catalogueLabel = ideaFallback ? l("ChinaSuuq ideas", "Fikradaha ChinaSuuq") : l("ChinaSuuq catalogue", "Liiska ChinaSuuq");
  const categoryTitle = l("Category", "Qaybta");
  const sortTitle = l("Sort by", "Kala saar");
  const options = !panel ? [] : panel === "category"
    ? [
        { key: "all", label: l("All categories", "Dhammaan qaybaha"), select: () => setCategory("all"),
          art: <Shapes size={20} color={COLORS.primaryDark} /> },
        ...browse.categories.map(c => {
          const icon = categoryIllustration(c);
          return {
            key: c.id, label: categoryLabel(c, locale), select: () => setCategory(c.id),
            art: icon ? <Image source={icon} style={styles.categoryIcon} contentFit="contain" /> : <Shapes size={20} color={COLORS.primaryDark} />,
          };
        }),
      ]
    : SORTS.map(s => ({
        key: s.key, label: s[locale], select: () => setSort(s.key), art: <s.Icon size={19} color={COLORS.primaryDark} />,
      }));
  const compactCategories = panel === "category" && width >= 360 && fontScale < 1.28;
  const current = panel === "category" ? selectedCat?.id ?? "all" : sort;
  const openPanel = (next: "category" | "sort") => {
    Keyboard.dismiss();
    void Haptics.selectionAsync();
    setPanel(next);
  };

  /* ── AI Smart Search ─────────────────────────────────────────── */
  const [aiState, setAiState] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [aiOrder, setAiOrder] = useState<string[]>([]);
  // Bumped whenever the search context changes so a slow ai-chat reply for an
  // old query can never reorder (or "fail") the results the user is looking at
  // now — stale AI responses are ignored, not raced.
  const aiGenRef = useRef(0);

  const runAiSearch = async () => {
    if (!apiConfigured || looksLikeLink(debouncedQuery) || aiState === "loading" || debouncedQuery.trim().length < 3) return;
    const gen = ++aiGenRef.current;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setAiState("loading");
    const compact = filteredProducts.slice(0, 40).map((p) => ({
      id: p.id,
      title: p.title_english || p.title_original,
      category: p.category,
      price_usd: p.price_usd_estimated,
    }));
    // The library waits 20s for the model — too long to leave a customer
    // staring at a spinner. Cut our own losses at 8s and keep showing the
    // results unranked (aiState → failed hides the overlay ordering).
    const ranked = await Promise.race([
      aiRankProducts(debouncedQuery.trim(), compact),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 8_000)),
    ]).catch(() => null);
    if (gen !== aiGenRef.current) return;
    if (ranked) {
      setAiOrder(ranked.map((r) => r.id));
      setAiState("done");
    } else {
      setAiState("failed");
    }
  };

  const clearAi = () => {
    aiGenRef.current++;
    setAiState("idle");
    setAiOrder([]);
  };

  // Picks were ranked for the previous query — drop them (and any in-flight
  // reply) as soon as the settled query changes so the list never shows a
  // stale AI order.
  useEffect(() => {
    aiGenRef.current++;
    setAiState("idle");
    setAiOrder([]);
  }, [debouncedQuery, sort, marketplaceFilter, selectedCat]);

  // AI-ordered + regular products, AI picks first when active
  const displayProducts = useMemo(() => {
    if (aiState !== "done") return filteredProducts;
    const rank = new Map(aiOrder.map((id, i) => [id, i]));
    return [...filteredProducts].sort(
      (a, b) => (rank.has(a.id) ? rank.get(a.id)! : 999) - (rank.has(b.id) ? rank.get(b.id)! : 999)
    );
  }, [filteredProducts, aiState, aiOrder]);

  const displayRows = useMemo(() => browseRows([...displayProducts, ...catalogPicks]), [displayProducts, catalogPicks]);

  const sortLabel = SORTS.find((option) => option.key === sort)?.[locale];
  const list = useRef<FlatList<BrowseItem[]>>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [debouncedQuery, category, marketplaceFilter, sort, aiState]);
  const retry = (
    <GlassPressable
      tone="peach"
      onPress={() => {
        void Haptics.selectionAsync();
        setReloadTick(t => t + 1);
      }}
      style={[styles.retry, onlyIdeas && styles.inlineRetry]}
    >
      <RefreshCw size={16} color={COLORS.primaryDark} />
      <Text style={styles.retryText}>{l("Try again", "Isku day mar kale")}</Text>
    </GlassPressable>
  );

  return (
    <SearchStudio
      initialMode={initialMode}
      focusOnOpen={!params.tab && !params.category && initialMode !== "image" && !searchText}
      activeMarket={marketplaceFilter}
      setMarket={setMarketplaceFilter}
      query={query}
      setQuery={setQuery}
      onExample={(term) => { setQuery(term); setDebouncedQuery(term); clearFilters(); }}
    >
      {(controls) => (
        <>
          <FlatList
            ref={list}
            data={displayRows}
            keyExtractor={rowKey}
            contentContainerStyle={styles.grid}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListHeaderComponent={
              <View>
                {controls}
                {(!loading || onlyIdeas) && (
                  <View style={styles.filters}>
                    <GlassPressable
                      accessibilityLabel={categoryTitle}
                      accessibilityValue={{ text: selectedCat ? categoryLabel(selectedCat, locale) : l("All categories", "Dhammaan qaybaha") }}
                      accessibilityState={{ expanded: panel === "category" }}
                      tone={selectedCat ? "peach" : "clear"}
                      style={styles.filterBtn}
                      onPress={() => openPanel("category")}
                    >
                      <Shapes size={17} color={COLORS.primaryDark} />
                      <Text style={styles.filterLabel} numberOfLines={1}>{selectedCat ? categoryLabel(selectedCat, locale) : categoryTitle}</Text>
                      <ChevronDown size={15} color={COLORS.gray600} />
                    </GlassPressable>
                    <GlassPressable
                      accessibilityLabel={l("Sort products", "Kala saar alaabta")}
                      accessibilityValue={{ text: sortLabel }}
                      accessibilityState={{ expanded: panel === "sort" }}
                      tone={sort !== "relevance" ? "peach" : "clear"}
                      style={styles.filterBtn}
                      onPress={() => openPanel("sort")}
                    >
                      <ArrowUpDown size={17} color={COLORS.primaryDark} />
                      <Text style={styles.filterLabel} numberOfLines={1}>{sort === "relevance" ? sortTitle : sortLabel}</Text>
                      <ChevronDown size={15} color={COLORS.gray600} />
                    </GlassPressable>
                  </View>
                )}
                {(!loading || onlyIdeas) && <View style={styles.resultRow}>
                  <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.resultText}>
                    {catalogueLabel}{resultCount > 0 ? " · " + resultCount : ""}
                  </Text>
                  {loading && <ActivityIndicator color={COLORS.primary} />}
                  {aiState === "loading" && (
                    <GlassPressable
                      accessibilityRole="button"
                      onPress={clearAi}
                      style={styles.aiBtn}
                    >
                      <ActivityIndicator size="small" color={COLORS.primary} />
                      <Text style={styles.aiText}>{l("Cancel AI", "Jooji AI")}</Text>
                    </GlassPressable>
                  )}
                  {apiConfigured && filteredProducts.length > 1 && query === debouncedQuery && !looksLikeLink(query) && query.trim().length >= 3 && query.trim().length <= 160 && aiState !== "loading" && !loadFailed && (
                    <GlassPressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: aiState === "done" }}
                      onPress={aiState === "done" ? clearAi : runAiSearch}
                      tone={aiState === "done" ? "peach" : "clear"}
                      style={[styles.aiBtn, aiState === "done" && styles.aiActive]}
                    >
                      <Sparkles size={15} color="#AC4302" />
                      <Text style={styles.aiText}>
                        {aiState === "done" ? l("AI on", "AI wuu shidan yahay") : l("AI pick", "Xulashada AI")}
                      </Text>
                    </GlassPressable>
                  )}
                </View>}
                {aiState === "failed" && (
                  <Text accessibilityLiveRegion="polite" style={styles.status}>
                    {l("AI is unavailable. Showing the original order.", "AI lama heli karo. Kala horreyntii hore ayaa muuqata.")}
                  </Text>
                )}
                {onlyIdeas && !loadFailed && (
                  <Text style={styles.status}>{ideaFallback
                    ? l("Saved examples · Supplier listings appear separately", "Tusaalooyin kaydsan · Natiijooyinka suuqu gooni ayay u soo baxaan")
                    : l("Sourcing ideas", "Fikrado aad qiime u dalban karto")}</Text>
                )}
                {loadFailed && onlyIdeas && (
                  <View style={styles.failure}>
                    <Text style={styles.failureText}>{l("Catalogue unavailable. Showing ideas saved on this device.",
                      "Liiska lama heli karo. Waxaad arkaysaa fikradaha qalabkan ku kaydsan.")}</Text>
                    {retry}
                  </View>
                )}
              </View>
            }
            ListEmptyComponent={
              loading ? <LoadingSpinner fullScreen /> : liveSelection && !loadFailed ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptySubtitle}>{l(
                    `Search ${names[marketplaceFilter]} above for live supplier listings.`,
                    `Riix “Ka raadi ${names[marketplaceFilter]}” si aad u aragto alaabta iibiyeyaasha.`
                  )}</Text>
                  <GlassPressable tone="peach" style={styles.retry} onPress={clearFilters}>
                    <Text style={styles.retryText}>{l("Browse all markets", "Eeg suuqyada oo dhan")}</Text>
                  </GlassPressable>
                </View>
              ) : loadFailed ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyTitle}>{l("Couldn’t load the ChinaSuuq catalogue", "Liiska ChinaSuuq lama soo gelin karo")}</Text>
                  <Text style={styles.emptySubtitle}>
                    {l("Check your connection and try again. Your saved items are safe.",
                      "Hubi internetka oo mar kale isku day. Alaabta aad kaydisay waa kuu jirtaa.")}
                  </Text>
                  {retry}
                  {hasFilters && (
                    <GlassPressable style={styles.retry} onPress={clearFilters}>
                      <Text style={styles.retryText}>{l("Clear filters", "Nadiifi shaandhada")}</Text>
                    </GlassPressable>
                  )}
                </View>
              ) : filteredProducts.length === 0 ? (
                <View style={styles.emptyState}>
                  {!offerOtherMatches && <Image source={EMPTY_SEARCH_IMG} style={styles.emptyImg} contentFit="contain" transition={reduced ? 0 : 150} />}
                  <Text style={styles.emptyTitle}>
                    {allSelected ? l("No matches in the ChinaSuuq catalogue", "Liiska ChinaSuuq waxba lagama helin")
                      : l(`No catalogue matches with ${names[marketplaceFilter]} selected`,
                        `Liiska ChinaSuuq waxba lagama helin marka la doorto ${names[marketplaceFilter]}`)}
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {offerOtherMatches
                      ? catalogueMatches.length > 0
                        ? l("The catalogue has matches from other markets.", "Liiska waxaa ku jira alaab u dhiganta oo ka timid suuqyo kale.")
                        : l("ChinaSuuq has matching sourcing ideas.", "ChinaSuuq waxay haysaa fikrado ku habboon raadintaada.")
                      : l("Try another keyword or change your filters.", "Isku day erey kale ama beddel shaandhada.")}
                  </Text>
                  {offerOtherMatches ? (
                    <GlassPressable tone="peach" style={styles.retry} onPress={() => setMarketplaceFilter("auto")}>
                      <Text style={styles.retryText}>{l("Show all catalogue matches", "Muuji dhammaan natiijooyinka")}</Text>
                    </GlassPressable>
                  ) : hasFilters && (
                    <GlassPressable tone="peach" style={styles.retry} onPress={clearFilters}>
                      <Text style={styles.retryText}>{l("Clear filters", "Nadiifi shaandhada")}</Text>
                    </GlassPressable>
                  )}
                </View>
              ) : undefined
            }
            renderItem={renderSearchRow}
            initialNumToRender={5}
            maxToRenderPerBatch={5}
            windowSize={7}
            removeClippedSubviews
            showsVerticalScrollIndicator={false}
          />

          {panel && (
            <Modal transparent animationType={reduced ? "none" : "fade"} onRequestClose={() => setPanel(null)}>
              <View style={styles.sortBackdrop}>
                <Pressable
                  accessibilityLabel={l("Close", "Xir")}
                  accessibilityRole="button"
                  style={StyleSheet.absoluteFill}
                  onPress={() => setPanel(null)}
                />
                <SafeAreaView style={styles.sortPanel} edges={["bottom"]}>
                  <View style={styles.handle} />
                  <View style={styles.sortHeading}>
                    <Text accessibilityRole="header" style={styles.sortTitle}>{panel === "category" ? categoryTitle : sortTitle}</Text>
                    <GlassPressable
                      accessibilityRole="button"
                      accessibilityLabel={l("Close", "Xir")}
                      onPress={() => setPanel(null)}
                      style={styles.backBtn}
                    >
                      <X size={22} color={COLORS.black} />
                    </GlassPressable>
                  </View>
                  <ScrollView bounces={false}>
                    {panel === "sort" && !!catalogPicks.length && (
                      <Text style={styles.status}>
                        {l("Prices, ratings and sales apply to catalogue listings only.",
                          "Qiimaha, qiimeynta iyo iibku waxay khuseeyaan alaabta liiska ku jirta oo keliya.")}
                      </Text>
                    )}
                    <View style={compactCategories && styles.optionGrid}>
                      {options.map((s) => (
                        <GlassPressable
                          key={s.key}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: current === s.key }}
                          tone={current === s.key ? "peach" : "clear"}
                          style={[styles.sortOption, compactCategories && styles.optionTile, current === s.key && styles.sortOptionActive]}
                          onPress={() => { void Haptics.selectionAsync(); s.select(); setPanel(null); }}
                        >
                          <View style={styles.optionIcon}>{s.art}</View>
                          <Text style={[styles.sortOptionText, compactCategories && styles.tileText, current === s.key && styles.sortOptionTextActive]}>
                            {s.label}
                          </Text>
                          {current === s.key && <Check size={compactCategories ? 15 : 20} color={COLORS.primaryDark} />}
                        </GlassPressable>
                      ))}
                    </View>
                  </ScrollView>
                </SafeAreaView>
              </View>
            </Modal>
          )}
        </>
      )}
    </SearchStudio>
  );
}

const styles = StyleSheet.create({
  loginProduct: { color: COLORS.textSecondary, fontFamily: FONTS.medium, fontSize: 15, marginVertical: SPACING.md },
  backBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: COLORS.gray300, alignSelf: "center", marginBottom: 10 },
  optionGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 2 },
  optionTile: { width: "48.8%", paddingHorizontal: 8, minHeight: 60, gap: 6 },
  tileText: { fontSize: 13, lineHeight: 17 },
  filters: { paddingHorizontal: SPACING.lg, paddingTop: 6, flexDirection: "row", gap: 10 },
  filterBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9,
    borderRadius: 22, borderColor: COLORS.border, borderWidth: 1, shadowOpacity: .04, elevation: 1,
  },
  filterLabel: { flex: 1, fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  status: { paddingHorizontal: 16, fontSize: 13, color: COLORS.textSecondary, fontFamily: FONTS.regular, paddingBottom: 6 },
  failure: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 12, flexWrap: "wrap" },
  failureText: { flexGrow: 1, flexBasis: 146, fontSize: 12, lineHeight: 17, color: COLORS.textSecondary, fontFamily: FONTS.regular },
  inlineRetry: { marginTop: 0, paddingHorizontal: 12 },
  optionIcon: { alignItems: "center", justifyContent: "center", width: 34 },
  categoryIcon: { width: 32, height: 32, borderRadius: 9 },
  sortBackdrop: { flex: 1, backgroundColor: "rgba(40, 26, 14, 0.32)", justifyContent: "flex-end" },
  sortPanel: {
    backgroundColor: COLORS.warmWhite, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, paddingTop: 10, maxHeight: "86%", width: "100%", maxWidth: 570, alignSelf: "center",
  },
  sortHeading: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingLeft: SPACING.xs, marginBottom: SPACING.md,
  },
  sortTitle: { flex: 1, fontSize: 22, fontFamily: FONTS.bold, letterSpacing: -0.7, color: COLORS.black },
  sortOption: {
    flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: 52,
    borderRadius: RADIUS.lg, paddingVertical: 9, paddingHorizontal: SPACING.lg,
    marginBottom: 8, borderWidth: 1, borderColor: COLORS.border, shadowOpacity: .02, elevation: 0,
  },
  sortOptionActive: { borderColor: COLORS.primary },
  sortOptionText: { flex: 1, fontSize: 15, fontFamily: FONTS.medium, color: COLORS.black },
  sortOptionTextActive: { color: "#9B3D04", fontFamily: FONTS.bold },
  resultRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginVertical: 5, minHeight: 38,
  },
  resultText: { flex: 1, fontSize: 18, letterSpacing: -0.6, color: COLORS.black, fontFamily: FONTS.bold },
  aiBtn: {
    flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 11, minHeight: 44,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.white, borderColor: "#F1D4BC", borderWidth: 1, maxWidth: "55%",
  },
  aiText: { flexShrink: 1, fontSize: 12, fontFamily: FONTS.bold, color: "#93400D" },
  aiActive: { borderColor: "#FF8936", backgroundColor: "#FFEAD0" },
  grid: { paddingBottom: 40, flexGrow: 1 },
  emptyState: { alignItems: "center", padding: SPACING.xxl },
  emptyImg: { width: 142, height: 142, borderRadius: 71, marginBottom: SPACING.md },
  emptyTitle: {
    textAlign: "center", fontSize: 20, letterSpacing: -0.55, fontFamily: FONTS.bold,
    color: COLORS.black, marginBottom: SPACING.sm,
  },
  emptySubtitle: {
    fontSize: 14, lineHeight: 21, color: "#6D6056", textAlign: "center", maxWidth: 340, fontFamily: FONTS.regular,
  },
  retry: {
    marginTop: SPACING.lg, flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: 46,
    paddingHorizontal: SPACING.lg, borderRadius: RADIUS.pill,
  },
  retryText: { flexShrink: 1, textAlign: "center", fontSize: 14, fontFamily: FONTS.bold, color: "#9D4100" },
});
