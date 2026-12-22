import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TouchableOpacity,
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
} from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useRouter, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { getProducts } from "@/db";
import { ProductCard } from "@/components/home/ProductCard";
import { CategoryChips } from "@/components/home/CategoryChips";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { productInCategory } from "@/api/categories";
import { useI18n } from "@/lib/i18n";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";
import { Image } from "expo-image";
import { aiRankProducts } from "@/lib/ai";
import { SafeAreaView } from "react-native-safe-area-context";
import { SearchStudio, looksLikeLink } from "@/components/home/SearchStudio";
import { isMarket, MarketLogo, names } from "@/components/home/SearchMarkets";
import { apiConfigured } from "@/lib/marketApi";
import type { Product } from "@/types";

const EMPTY_SEARCH_IMG = require("../../assets/screens/empty_search.png");

// Derived filter chips from data (plus "All")
type SortKey = "relevance" | "price-asc" | "price-desc" | "rating" | "sales";

const SORTS: { key: SortKey; en: string; so: string }[] = [
  { key: "relevance", en: "Relevance", so: "Ku habboon" },
  { key: "price-asc", en: "Price: low to high", so: "Qiimaha ugu hooseeya" },
  { key: "price-desc", en: "Price: high to low", so: "Qiimaha ugu sarreeya" },
  { key: "rating", en: "Top rated", so: "Qiimeynta ugu sarreysa" },
  { key: "sales", en: "Best selling", so: "Ugu iibka badan" },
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
    target = `${p.title_english} ${p.title_original} ${p.title_somali}`.toLowerCase();
    matchTargetCache.set(p, target);
  }
  return target;
}

function matchesQuery(p: Product, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const target = matchTarget(p);
  return tokens.every((token) => target.includes(token));
}

/**
 * Search sits between the customer and the buy button and had no boundary of
 * its own: one product row the grid could not render (a null title, a bad
 * image) used to take the whole app to the root fallback. Wrapping the
 * component covers every render path — skeleton, no-results, results — without
 * changing any of them.
 */
export default function SearchScreen() {
  return (
    <RouteErrorBoundary>
      <SearchScreenContent />
    </RouteErrorBoundary>
  );
}

function SearchScreenContent() {
  const router = useRouter();
  const params = useLocalSearchParams<{ marketplace?: string; q?: string; photo?: string; mode?: string; category?: string }>();
  const { locale } = useI18n();
  const somali = locale === "so";
  const l = (en: string, so: string) => (somali ? so : en);
  const searchText = typeof params.q === "string" ? params.q : "";
  const initialMode = params.photo === "1" || params.mode === "image" ? "image"
    : params.mode === "link" || looksLikeLink(searchText) ? "link" : "keyword";
  const initialFilter = params.category ? "cat:" + params.category : params.marketplace || "all";

  const [query, setQuery] = useState(searchText);
  // Filtering (and therefore list re-layout) follows the settled query, not
  // every keystroke: while the customer is typing, the visible results only
  // recompute once input pauses for 250ms. No Supabase/DB fetch happens per
  // keystroke at all — getProducts() runs once above and serves the local
  // cache — so this debounce is about JS-thread smoothness while typing.
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [marketplaceFilter, setMarketplaceFilter] = useState<string>(
    initialFilter
  );
  const [sort, setSort] = useState<SortKey>("relevance");
  const [showSort, setShowSort] = useState(false);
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
    getProducts()
      .then((data) => {
        if (active) setProducts(data);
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

  useEffect(() => { setMarketplaceFilter(initialFilter); }, [initialFilter]);
  useEffect(() => { setQuery(searchText); }, [searchText]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(id);
  }, [query]);

  // The SAME real-category vocabulary the home chips use (live `categories`
  // rows with bilingual names, sorted, counted; the cached catalog's own text
  // values only as fallback). Two ad-hoc chip lists — one raw-text here, one
  // hardcoded there — is exactly what this replaces.
  const browse = useBrowseCategories(products);

  const marketplaces = useMemo(() => {
    const set = new Set(products.map((p) => p.marketplace).filter(isMarket));
    return Array.from(set).sort();
  }, [products]);

  // Split the settled query into tokens once; the filter then only does
  // string.includes per product instead of re-splitting the query per product.
  const queryTokens = useMemo(
    () => normalize(debouncedQuery).split(/\s+/).filter(Boolean),
    [debouncedQuery]
  );

  const filteredProducts = useMemo(() => {
    // The chips share one selection state: a bare value is a marketplace, a
    // "cat:<id>" value is a real category (uuid, or `text:<key>` for derived
    // fallback rows), "all"/"category-all" mean no narrowing. Matching goes
    // through productInCategory — FK id OR the normalized text alias — so the
    // 0%-populated `category_id` in production can never hollow out results.
    const isCategoryFilter = marketplaceFilter.startsWith("cat:");
    const categoryValue = isCategoryFilter ? marketplaceFilter.slice(4) : "";
    const selectedCat = isCategoryFilter
      ? browse.categories.find((c) => c.id === categoryValue) ?? null
      : null;
    let list = products.filter((p) => {
      if (marketplaceFilter !== "all" && marketplaceFilter !== "category-all") {
        if (isCategoryFilter) {
          if (!selectedCat || !productInCategory(p, selectedCat)) return false;
        } else if (p.marketplace !== marketplaceFilter) {
          return false;
        }
      }
      return matchesQuery(p, queryTokens);
    });

    // Sort
    list = [...list].sort((a, b) => {
      switch (sort) {
        case "price-asc":
          return a.price_usd_estimated - b.price_usd_estimated;
        case "price-desc":
          return b.price_usd_estimated - a.price_usd_estimated;
        case "rating":
          return b.supplier_rating - a.supplier_rating;
        case "sales":
          return b.sales_count - a.sales_count;
        default:
          return 0;
      }
    });
    return list;
  }, [products, queryTokens, marketplaceFilter, sort, browse.categories]);

  const pickSort = (key: SortKey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSort(key);
    setShowSort(false);
  };

  /* ── AI Smart Search ─────────────────────────────────────────── */
  const [aiState, setAiState] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [aiPicks, setAiPicks] = useState<Record<string, string>>({});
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
    ]);
    if (gen !== aiGenRef.current) return;
    if (ranked) {
      const reasons: Record<string, string> = {};
      ranked.forEach((r) => { reasons[r.id] = r.reason; });
      setAiPicks(reasons);
      setAiOrder(ranked.map((r) => r.id));
      setAiState("done");
    } else {
      setAiState("failed");
    }
  };

  const clearAi = () => {
    aiGenRef.current++;
    setAiState("idle");
    setAiPicks({});
    setAiOrder([]);
  };

  // Picks were ranked for the previous query — drop them (and any in-flight
  // reply) as soon as the settled query changes so the list never shows a
  // stale AI order.
  useEffect(() => {
    aiGenRef.current++;
    setAiState("idle");
    setAiPicks({});
    setAiOrder([]);
  }, [debouncedQuery]);

  // AI-ordered + regular products, AI picks first when active
  const displayProducts = useMemo(() => {
    if (aiState !== "done") return filteredProducts;
    const rank = new Map(aiOrder.map((id, i) => [id, i]));
    return [...filteredProducts].sort(
      (a, b) => (rank.has(a.id) ? rank.get(a.id)! : 999) - (rank.has(b.id) ? rank.get(b.id)! : 999)
    );
  }, [filteredProducts, aiState, aiOrder]);

  // Two cards per row, chunked explicitly: keeps the exact two-column grid
  // look (ProductCard stays 48% wide inside its own row) and lets the FlatList
  // virtualize whole rows independent of RN-version cell behaviour.
  const displayRows = useMemo(() => {
    const rows: Product[][] = [];
    for (let i = 0; i < displayProducts.length; i += 2) {
      rows.push(displayProducts.slice(i, i + 2));
    }
    return rows;
  }, [displayProducts]);

  const sortLabel = SORTS.find((option) => option.key === sort)?.[locale];
  const marketSelected = !marketplaceFilter.startsWith("cat:") && marketplaceFilter !== "category-all";
  const count = filteredProducts.length;

  return (
    <SearchStudio
      initialMode={initialMode}
      activeMarket={isMarket(marketplaceFilter) ? marketplaceFilter : "auto"}
      setMarket={(id) => setMarketplaceFilter(id === "auto" ? "all" : id)}
      query={query}
      setQuery={setQuery}
      onExample={(term) => { setQuery(term); setDebouncedQuery(term); setMarketplaceFilter("all"); }}
      sortButton={
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={l("Sort products", "Kala saar alaabta")}
            accessibilityValue={{ text: sortLabel }}
            accessibilityState={{ expanded: showSort }}
            style={[styles.filterBtn, (showSort || sort !== "relevance") && styles.filterBtnActive]}
            activeOpacity={0.7}
            onPress={() => {
              Keyboard.dismiss();
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setShowSort(true);
            }}
          >
            <ArrowUpDown size={19} color={showSort || sort !== "relevance" ? COLORS.white : "#AF4304"} />
          </TouchableOpacity>
      }
    >
        {loading ? (
          <LoadingSpinner fullScreen />
        ) : (
          <FlatList
            data={displayRows}
            keyExtractor={(row) => row[0].id}
            contentContainerStyle={styles.grid}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            ListHeaderComponent={
              <View>
                {!loadFailed && (
                  <>
                    <Text style={styles.catalogTitle}>
                      {l("ChinaSuuq catalogue", "Liiska ChinaSuuq")}{isMarket(marketplaceFilter) ? " · " + names[marketplaceFilter] : ""}
                    </Text>
                    {!apiConfigured && (marketplaces.length > 0 || marketplaceFilter !== "all") && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={styles.filterContent}
                      >
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityState={{ selected: !marketSelected || marketplaceFilter === "all" }}
                          onPress={() => setMarketplaceFilter("all")}
                          style={[styles.chip, (!marketSelected || marketplaceFilter === "all") && styles.chipActive]}
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.chipText, (!marketSelected || marketplaceFilter === "all") && styles.chipTextActive]}>
                            {l("All markets", "Suuqyada oo dhan")}
                          </Text>
                        </TouchableOpacity>
                        {marketplaces.map((m) => {
                          const selected = marketplaceFilter === m;
                          const brand = isMarket(m) ? m : null;
                          return (
                            <TouchableOpacity
                              key={m}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => setMarketplaceFilter(m)}
                              style={[styles.chip, selected && styles.chipActive]}
                              activeOpacity={0.7}
                            >
                              {brand && <MarketLogo market={brand} size={21} />}
                              <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                                {brand ? names[brand] : m}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    )}

                    <CategoryChips
                      categories={browse.categories}
                      selected={marketplaceFilter.startsWith("cat:") ? marketplaceFilter.slice(4) : "all"}
                      onSelect={(id) => setMarketplaceFilter(id === "all" ? "category-all" : `cat:${id}`)}
                      totalCount={products.length}
                    />
                  </>
                )}

                <View style={styles.resultRow}>
                  <Text accessibilityRole="header" style={styles.resultText}>
                    {loadFailed
                      ? l("Catalogue unavailable", "Liiska lama heli karo")
                      : `${count} ${l(count === 1 ? "product" : "products", "badeeco")}`}
                  </Text>
                  {aiState === "loading" && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      onPress={clearAi}
                      style={styles.aiBtn}
                    >
                      <ActivityIndicator size="small" color={COLORS.primary} />
                      <Text style={styles.aiText}>{l("Cancel AI", "Jooji AI")}</Text>
                    </TouchableOpacity>
                  )}
                  {apiConfigured && !looksLikeLink(debouncedQuery) && debouncedQuery.trim().length >= 3 && aiState !== "loading" && !loadFailed && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityState={{ selected: aiState === "done" }}
                      onPress={aiState === "done" ? clearAi : runAiSearch}
                      style={[styles.aiBtn, aiState === "done" && styles.aiActive]}
                    >
                      <Sparkles size={15} color="#AC4302" />
                      <Text style={styles.aiText}>
                        {aiState === "done" ? l("AI on", "AI wuu shidan yahay") : l("AI pick", "Xulashada AI")}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            }
            ListEmptyComponent={
              loadFailed ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyTitle}>{l("Couldn’t load products", "Alaabta lama soo gelin karo")}</Text>
                  <Text style={styles.emptySubtitle}>
                    {l("Check your connection and try again. Your saved items are safe.",
                      "Hubi internetka oo mar kale isku day. Alaabta aad kaydisay waa kuu jirtaa.")}
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setReloadTick((t) => t + 1);
                    }}
                    activeOpacity={0.8}
                    style={styles.retry}
                  >
                    <RefreshCw size={16} color="#AF4304" />
                    <Text style={styles.retryText}>{l("Try again", "Isku day mar kale")}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.emptyState}>
                  <Image source={EMPTY_SEARCH_IMG} style={styles.emptyImg} contentFit="contain" transition={150} />
                  <Text style={styles.emptyTitle}>{l("No catalogue matches", "Liiska lagama helin")}</Text>
                  <Text style={styles.emptySubtitle}>
                    {l("Try another keyword or change your filters.", "Isku day erey kale ama beddel shaandhada.")}
                  </Text>
                  {marketplaceFilter !== "all" && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      style={styles.retry}
                      onPress={() => setMarketplaceFilter("all")}
                    >
                      <Text style={styles.retryText}>{l("Clear filters", "Nadiifi shaandhada")}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )
            }
            renderItem={({ item: row }) => (
              <View style={styles.gridRow}>
                {row.map((p) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    eventKind="search_click"
                    onPress={() => router.push(`/product/${p.id}`)}
                  />
                ))}
                {row.length === 1 ? <View style={styles.gridOddSpacer} /> : null}
              </View>
            )}
            initialNumToRender={5}
            maxToRenderPerBatch={5}
            windowSize={7}
            removeClippedSubviews
            showsVerticalScrollIndicator={false}
          />
        )}

      {showSort && (
        <Modal transparent animationType="fade" onRequestClose={() => setShowSort(false)}>
          <View style={styles.sortBackdrop}>
            <Pressable
              accessibilityLabel={l("Close", "Xir")}
              accessibilityRole="button"
              style={StyleSheet.absoluteFill}
              onPress={() => setShowSort(false)}
            />
            <SafeAreaView style={styles.sortPanel} edges={["bottom"]}>
              <View style={styles.sortHeading}>
                <Text style={styles.sortTitle}>{l("Sort by", "Kala saar")}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={l("Close", "Xir")}
                  onPress={() => setShowSort(false)}
                  style={styles.backBtn}
                >
                  <X size={22} color={COLORS.black} />
                </TouchableOpacity>
              </View>
              <ScrollView bounces={false}>
                {SORTS.map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: sort === s.key }}
                    style={[styles.sortOption, sort === s.key && styles.sortOptionActive]}
                    onPress={() => pickSort(s.key)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.sortOptionText, sort === s.key && styles.sortOptionTextActive]}>
                      {s[locale]}
                    </Text>
                    {sort === s.key && <Check size={20} color="#B64500" />}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </SafeAreaView>
          </View>
        </Modal>
      )}

    </SearchStudio>
  );
}

const styles = StyleSheet.create({
  backBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  filterBtn: {
    width: 44, height: 44, justifyContent: "center", alignItems: "center",
    borderRadius: 16, backgroundColor: COLORS.white, borderWidth: 1, borderColor: "#F2DAC7",
  },
  filterBtnActive: { backgroundColor: "#FF680D", borderColor: "#FF680D" },
  filterContent: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, paddingBottom: 10 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 7, minHeight: 40, paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm, borderRadius: RADIUS.pill, backgroundColor: COLORS.white,
    borderWidth: 1, borderColor: "#F0E4D8",
  },
  chipActive: { backgroundColor: "#FFF0DE", borderColor: "#FFA05A" },
  chipText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  chipTextActive: { color: "#9B3D04", fontFamily: FONTS.bold },
  sortBackdrop: { flex: 1, backgroundColor: "rgba(40, 26, 14, 0.32)", justifyContent: "flex-end" },
  sortPanel: {
    backgroundColor: COLORS.warmWhite, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: SPACING.lg, maxHeight: "86%", width: "100%", maxWidth: 570, alignSelf: "center",
  },
  sortHeading: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingLeft: SPACING.md, marginBottom: SPACING.sm,
  },
  sortTitle: { fontSize: 22, fontFamily: FONTS.bold, letterSpacing: -0.7, color: COLORS.black },
  sortOption: {
    flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: 52,
    borderRadius: RADIUS.lg, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg,
  },
  sortOptionActive: { backgroundColor: "#FFEDD8" },
  sortOptionText: { flex: 1, fontSize: 15, fontFamily: FONTS.medium, color: COLORS.black },
  sortOptionTextActive: { color: "#9B3D04", fontFamily: FONTS.bold },
  resultRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginVertical: SPACING.md, minHeight: 36,
  },
  resultText: { flex: 1, fontSize: 18, letterSpacing: -0.6, color: COLORS.black, fontFamily: FONTS.bold },
  aiBtn: {
    flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 11, minHeight: 36,
    borderRadius: RADIUS.pill, backgroundColor: COLORS.white, borderColor: "#F1D4BC", borderWidth: 1, maxWidth: "55%",
  },
  aiText: { flexShrink: 1, fontSize: 12, fontFamily: FONTS.bold, color: "#93400D" },
  aiActive: { borderColor: "#FF8936", backgroundColor: "#FFEAD0" },
  catalogTitle: { paddingHorizontal: 16, fontSize: 16, letterSpacing: -0.4, fontFamily: FONTS.bold, marginBottom: 10, color: COLORS.black },
  grid: { paddingBottom: 40, flexGrow: 1 },
  gridRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: SPACING.lg },
  gridOddSpacer: { width: "48%" },
  emptyState: { alignItems: "center", padding: SPACING.xxl },
  emptyImg: { width: 155, height: 155, marginBottom: SPACING.md },
  emptyTitle: {
    textAlign: "center", fontSize: 20, letterSpacing: -0.55, fontFamily: FONTS.bold,
    color: COLORS.black, marginBottom: SPACING.sm,
  },
  emptySubtitle: {
    fontSize: 14, lineHeight: 21, color: "#6D6056", textAlign: "center", maxWidth: 340, fontFamily: FONTS.regular,
  },
  retry: {
    marginTop: SPACING.lg, flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: 46,
    paddingHorizontal: SPACING.lg, borderRadius: RADIUS.pill, backgroundColor: "#FFEDD9",
  },
  retryText: { fontSize: 14, fontFamily: FONTS.bold, color: "#9D4100" },
});
