import { SafeAreaView } from "react-native-safe-area-context";
import { BackButton } from "@/components/ui/BackButton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  ActivityIndicator,
} from "react-native";
import {
  Search,
  X,
  SlidersHorizontal,
  ArrowUpDown,
  RefreshCw,
  ArrowUpRight,
} from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useRouter, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { getProductsResult } from "@/db";
import { PickCard, pickIndex, useSavedPicks } from "@/components/home/SavedPicks";
import { BrowseRow, browseRows, type BrowseItem } from "@/components/home/BrowseRow";
import { CategoryChips } from "@/components/home/CategoryChips";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { MarketStrip } from "@/components/home/MarketStrip";
import { MARKETPLACES } from "@/lib/marketplaces";
import { marketplaceBySlug } from "@/config/marketplaceRegistry";
import { useFx } from "@/lib/exchange";
import { productInCategory } from "@/api/categories";
import { useI18n } from "@/lib/i18n";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";
import { Image } from "expo-image";
import { aiRankProducts } from "@/lib/ai";
import { Sparkles } from "lucide-react-native";
import type { Product } from "@/types";

const EMPTY_SEARCH_IMG = require("../../assets/icons/search.webp");

// Derived filter chips from data (plus "All")
type SortKey = "relevance" | "price-asc" | "price-desc" | "rating" | "sales";

const SORTS: { key: SortKey; labelKey: string }[] = [
  { key: "relevance", labelKey: "search.sortRelevance" },
  { key: "price-asc", labelKey: "search.sortPriceAsc" },
  { key: "price-desc", labelKey: "search.sortPriceDesc" },
  { key: "rating", labelKey: "search.sortTopRated" },
  { key: "sales", labelKey: "search.sortBestSelling" },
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
    target = [p.title_english, p.title_original, p.title_somali, p.category, p.marketplace].join(" ").toLowerCase();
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
  const params = useLocalSearchParams<{ marketplace?: string; q?: string; tab?: string; category?: string; group?: string }>();
  const saved = useSavedPicks();
  const initialTab = params.marketplace || params.tab === "catalog" ? "catalog" : params.tab === "picks" ? "picks" : null;
  const initialCategory = pickIndex.categories.some(c => c.id === params.category) ? params.category! : "all";
  const [scope, setScope] = useState<"picks" | "catalog" | null>(initialTab);
  const [pickCategory, setPickCategory] = useState(initialCategory);
  const { t, locale } = useI18n();

  const [focused, setFocused] = useState(false);
  const [query, setQuery] = useState(params.q ?? "");
  // Filtering (and therefore list re-layout) follows the settled query, not
  // every keystroke: while the customer is typing, the visible results only
  // recompute once input pauses for 250ms. No Supabase/DB fetch happens per
  // keystroke at all — getProducts() runs once above and serves the local
  // cache — so this debounce is about JS-thread smoothness while typing.
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [marketplaceFilter, setMarketplaceFilter] = useState<string>(
    params.marketplace ?? "all"
  );
  const [categoryFilter, setCategoryFilter] = useState(params.group || "all");
  const allSelected = marketplaceFilter === "all";
  const { cnyPerUsd } = useFx();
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
    getProductsResult(reloadTick > 0)
      .then((read) => {
        if (!active) return;
        setProducts(read.products);
        // getProductsResult never rejects; an empty list is a failure only
        // when the read itself could not answer.
        setLoadFailed(read.source === "unavailable");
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

  // Update marketplace when the home screen navigates here with a param.
  useEffect(() => {
    if (params.marketplace) {
      setMarketplaceFilter(params.marketplace);
    }
    if (params.q != null) {
      setQuery(params.q);
    }
    setScope(initialTab);
    setPickCategory(initialCategory);
  }, [params.marketplace, params.q, initialTab, initialCategory]);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query), 250);
    return () => clearTimeout(id);
  }, [query]);

  // The SAME real-category vocabulary the home chips use (live `categories`
  // rows with bilingual names, sorted, counted; the cached catalog's own text
  // values only as fallback). Two ad-hoc chip lists — one raw-text here, one
  // hardcoded there — is exactly what this replaces.
  const browse = useBrowseCategories(products, allSelected);

  const marketplaces = useMemo(() => {
    const set = new Set(products.map((p) => p.marketplace).filter(Boolean));
    return Array.from(new Set([...set, ...(allSelected ? [] : [marketplaceFilter])])).sort();
  }, [products, marketplaceFilter, allSelected]);

  // Split the settled query into tokens once; the filter then only does
  // string.includes per product instead of re-splitting the query per product.
  const queryTokens = useMemo(
    () => normalize(debouncedQuery).split(/\s+/).filter(Boolean),
    [debouncedQuery]
  );

  const filteredProducts = useMemo(() => {
    const selectedCat = browse.categories.find((c) => c.id === categoryFilter);
    const list = products.filter((product) =>
      (allSelected || product.marketplace === marketplaceFilter) &&
      (!selectedCat || productInCategory(product, selectedCat)) &&
      matchesQuery(product, queryTokens)
    );
    const price = (product: Product) => product.price_cny_min > 0 && cnyPerUsd > 0
      ? product.price_cny_min / cnyPerUsd : product.price_usd_estimated;
    list.sort((a, b) => {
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
    return list;
  }, [products, queryTokens, marketplaceFilter, categoryFilter, allSelected, sort, browse.categories, cnyPerUsd]);

  // Device picks are available even when the inventory endpoint is offline.
  // Keep a deliberate tab choice stable as the customer refines their query.
  const picks = useMemo(() => pickIndex.search(debouncedQuery, pickCategory), [debouncedQuery, pickCategory]);
  const catalogPicks = useMemo(() => {
    const ids = new Set(pickIndex.search(debouncedQuery).map(item => item.id));
    const filter = browse.categories.find(c => c.id === categoryFilter);
    return browse.picks.filter(p => ids.has(p.id) && (!filter || browse.groups.get(p.slug) === filter.id));
  }, [browse, debouncedQuery, categoryFilter]);
  const resultCount = filteredProducts.length + catalogPicks.length;
  const showPicks = pickIndex.categories.length > 0 &&
    (scope === "picks" || (scope === null && (picks.length > 0 || loadFailed)));
  const chooseTab = (tab: "picks" | "catalog") => {
    setScope(tab);
    setShowSort(false);
    Keyboard.dismiss();
  };
  const pickSort = (key: SortKey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSort(key);
    setShowSort(false);
  };

  /* ── AI Smart Search ─────────────────────────────────────────── */
  const [aiState, setAiState] = useState<"idle" | "loading" | "done" | "failed">("idle");
  const [aiOrder, setAiOrder] = useState<string[]>([]);
  // Bumped whenever the search context changes so a slow ai-chat reply for an
  // old query can never reorder (or "fail") the results the user is looking at
  // now — stale AI responses are ignored, not raced.
  const aiGenRef = useRef(0);

  const runAiSearch = async () => {
    if (aiState === "loading" || debouncedQuery.trim().length < 3) return;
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
    if (ranked?.length) {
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
  }, [debouncedQuery, sort, categoryFilter, marketplaceFilter]);

  // AI-ordered + regular products, AI picks first when active
  const displayProducts = useMemo(() => {
    if (aiState !== "done") return filteredProducts;
    const rank = new Map(aiOrder.map((id, i) => [id, i]));
    return [...filteredProducts].sort(
      (a, b) => (rank.has(a.id) ? rank.get(a.id)! : 999) - (rank.has(b.id) ? rank.get(b.id)! : 999)
    );
  }, [filteredProducts, aiState, aiOrder]);

  const displayRows = useMemo(() => browseRows([...displayProducts, ...catalogPicks]), [displayProducts, catalogPicks]);
  const renderRow = useCallback(({ item }: { item: BrowseItem[] }) => <BrowseRow items={item} search />, []);

  const so = locale === "so";
  const marketChoices = (
    <View style={styles.alternatives}>
      {query.trim() && !/https?:/i.test(query) ? (
        <>
          <Text style={styles.moreTitle}>{so ? "Ka raadi suuqa" : "Search a marketplace"}</Text>
          {MARKETPLACES.filter((m) => marketplaceBySlug(m.id)?.searchUrlTemplate).map((m) => (
            <TouchableOpacity key={m.id} accessibilityRole="button" style={styles.moreRow}
              onPress={() => router.push({ pathname: "/marketplace/[marketplace]", params: { marketplace: m.id, q: query.trim() } })}>
              <Image source={m.icon} style={styles.moreLogo} />
              <Text style={styles.moreText} numberOfLines={1}>{m.name} · {query.trim()}</Text>
              <ArrowUpRight size={18} color={COLORS.black} />
            </TouchableOpacity>
          ))}
        </>
      ) : <><Text style={styles.moreTitle}>{so ? "Eeg suuqyada" : "Browse marketplaces"}</Text><MarketStrip /></>}
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.keyboardView}
      >
        <View style={styles.searchRow}>
          <BackButton fallback="/(tabs)/home" />

          <View style={[styles.searchInput, focused && {borderColor: COLORS.primary}]}>
            <Search size={18} color={COLORS.gray400} />
            <TextInput
              style={styles.input}
              onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
              placeholder={t("search.placeholder")}
              placeholderTextColor={COLORS.gray400}
              value={query}
              onChangeText={setQuery}
              autoFocus={!params.q && !params.marketplace && !params.tab}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel={t("common.search")}
            />
            {query.length > 0 && (
              <TouchableOpacity
                onPress={() => setQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={t("search.clearSearch")}
              >
                <X size={18} color={COLORS.gray400} />
              </TouchableOpacity>
            )}
          </View>

          {!showPicks && <TouchableOpacity
            style={[styles.filterBtn, showSort && styles.filterBtnActive]}
            activeOpacity={0.7}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              Keyboard.dismiss();
              setShowSort((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityLabel={t("search.sortBy")}
            accessibilityState={{ expanded: showSort }}
          >
            <ArrowUpDown size={20} color={showSort ? COLORS.white : COLORS.black} />
          </TouchableOpacity>}
        </View>

        {pickIndex.categories.length > 0 && <View style={styles.tabs}>
          <TouchableOpacity accessibilityRole="tab" accessibilityState={{ selected: showPicks }}
            style={[styles.tab, showPicks && styles.activeTab]} onPress={() => chooseTab("picks")}>
            <Text numberOfLines={1} style={[styles.tabText, showPicks && styles.activeTabText]}>
              {so ? "Xulashada" : "Top picks"} · {picks.length}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="tab" accessibilityState={{ selected: !showPicks }}
            style={[styles.tab, !showPicks && styles.activeTab]} onPress={() => chooseTab("catalog")}>
            <Text numberOfLines={1} style={[styles.tabText, !showPicks && styles.activeTabText]}>
              {so ? "Kataloogga" : "Catalog"}{loading ? " …" : " · " + resultCount}
            </Text>
          </TouchableOpacity>
        </View>}

        {showPicks ? <>
          <View>
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterContent}>
              {[{id: "all", nameEn: "All", nameSo: "Dhammaan"},
                ...pickIndex.categories.filter(c => c.id === initialCategory),
                ...pickIndex.categories.filter(c => c.id !== initialCategory)].map(c => (
                <TouchableOpacity key={c.id} accessibilityRole="button"
                  accessibilityState={{ selected: pickCategory === c.id }}
                  style={[styles.chip, pickCategory === c.id && styles.chipActive]}
                  onPress={() => { Keyboard.dismiss(); setPickCategory(c.id); setScope("picks"); }}>
                  <Text style={[styles.chipText, pickCategory === c.id && styles.chipTextActive]}>
                    {so ? c.nameSo : c.nameEn}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
          <FlatList
            key={pickCategory + ":" + debouncedQuery}
            numColumns={2} data={picks} keyExtractor={p => p.id}
            columnWrapperStyle={styles.pickRow}
            contentContainerStyle={styles.pickGrid}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={4} maxToRenderPerBatch={4} windowSize={5}
            showsVerticalScrollIndicator={false}
            renderItem={({item}) => <View style={styles.pick}><PickCard item={item} saved={saved} /></View>}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>{t("search.noProducts")}</Text>
                <TouchableOpacity style={styles.retry} accessibilityRole="button"
                  onPress={() => { setPickCategory("all"); setQuery(""); setDebouncedQuery(""); }}>
                  <Text style={styles.retryLabel}>{so ? "Eeg dhammaan" : "Browse all picks"}</Text>
                </TouchableOpacity>
                {marketChoices}
              </View>
            }
          />
        </> : loading ? (
          <LoadingSpinner fullScreen />
        ) : (
          <>
            {/* Category chips */}
            <View>
              {marketplaces.length > 0 && <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterContent}
              >
                <TouchableOpacity
                  onPress={() => setMarketplaceFilter("all")}
                  style={[styles.chip, allSelected && styles.chipActive]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: allSelected }}
                >
                  <Text style={[styles.chipText, allSelected && styles.chipTextActive]}>
                    {t("categories.all")}
                  </Text>
                </TouchableOpacity>
                {marketplaces.map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => { setMarketplaceFilter(m); setCategoryFilter("all"); }}
                    style={[styles.chip, marketplaceFilter === m && styles.chipActive]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: marketplaceFilter === m }}
                  >
                    <Text style={[styles.chipText, marketplaceFilter === m && styles.chipTextActive]}>
                      {marketplaceBySlug(m)?.name ?? m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>}
              {browse.categories.length > 0 && <CategoryChips
                categories={params.group && params.group !== "all"
                  ? [...browse.categories.filter(c => c.id === params.group), ...browse.categories.filter(c => c.id !== params.group)]
                  : browse.categories}
                selected={categoryFilter}
                onSelect={setCategoryFilter}
              />}
            </View>

            {/* Sort dropdown */}
            {showSort && (
              <View style={styles.sortPanel}>
                {SORTS.map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    style={[styles.sortOption, sort === s.key && styles.sortOptionActive]}
                    onPress={() => pickSort(s.key)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: sort === s.key }}
                  >
                    <Text style={[styles.sortOptionText, sort === s.key && styles.sortOptionTextActive]}>
                      {t(s.labelKey)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Result count.
                The AI buttons used to live INSIDE the <Text>: on Android a
                pressable nested in text has no reliable hit area, so "AI on"
                and the cancel chip were often untappable. They are siblings
                in the row now. */}
            {products.length > 0 && <View style={styles.resultRow}>
              <SlidersHorizontal size={14} color={COLORS.textSecondary} />
              <Text style={styles.resultText}>
                {loadFailed
                  ? t("search.catalogueUnavailable")
                  : `${resultCount} ${
                      resultCount === 1 ? t("search.product") : t("search.products")
                    }`}
              </Text>
              {aiState === "loading" && (
                // In-flight AI must be cancellable — without this the only
                // escape is an up-to-8s spinner with no way out.
                <TouchableOpacity
                  onPress={clearAi}
                  style={styles.aiChipIdle}
                  accessibilityRole="button"
                  accessibilityLabel={t("search.aiCancel")}
                >
                  <ActivityIndicator size="small" color={COLORS.primary} />
                  <Text style={[styles.aiChipText, { color: COLORS.textSecondary }]}>
                    {t("search.aiCancel")}
                  </Text>
                </TouchableOpacity>
              )}
              {filteredProducts.length > 1 && debouncedQuery.trim().length >= 3 && aiState !== "loading" && !loadFailed && (
                <TouchableOpacity
                  onPress={aiState === "done" ? clearAi : runAiSearch}
                  style={[styles.aiChipIdle, aiState === "done" && styles.aiChipOn]}
                  accessibilityRole="button"
                  accessibilityLabel={aiState === "done" ? t("search.aiOn") : t("search.aiThinking")}
                  accessibilityState={{ selected: aiState === "done" }}
                >
                  <Sparkles size={12} color={aiState === "done" ? COLORS.white : COLORS.primary} />
                  <Text
                    style={[
                      styles.aiChipText,
                      aiState === "done" ? { color: COLORS.white } : { color: COLORS.primary },
                    ]}
                  >
                    {aiState === "done" ? t("search.aiOn") : t("search.aiPick")}
                  </Text>
                </TouchableOpacity>
              )}
            </View>}

            {aiState === "failed" && (
              <Text accessibilityLiveRegion="polite" style={styles.rankError}>{so
                ? "Kala horumarintu ma shaqayn. Natiijooyinkii caadiga ahaa ayaa muuqda."
                : "Smart sorting unavailable. Showing the regular results."}</Text>
            )}
            {loadFailed && catalogPicks.length > 0 && (
              <TouchableOpacity style={styles.retryCatalog} accessibilityRole="button" onPress={() => setReloadTick(tick => tick + 1)}>
                <RefreshCw size={15} color={COLORS.gray600} />
                <Text style={styles.resultText}>{so ? "Qiimaha lama helin. Isku day mar kale." : "Live inventory unavailable. Tap to retry."}</Text>
              </TouchableOpacity>
            )}
            {!catalogPicks.length && loadFailed ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.emptyState}>
                <Image source={require("../../assets/icons/offline.webp")} style={styles.emptyImg} contentFit="contain" />
                <Text style={styles.emptyTitle}>{t("search.couldNotLoad")}</Text>
                <Text style={styles.emptySubtitle}>{so ? "Hubi internetka kadibna isku day mar kale." : "Check your connection or browse a marketplace."}</Text>
                <TouchableOpacity accessibilityRole="button" style={styles.retry} onPress={() => setReloadTick((tick) => tick + 1)}>
                  <RefreshCw size={16} color={COLORS.black} /><Text style={styles.retryLabel}>{t("common.retry")}</Text>
                </TouchableOpacity>
                {marketChoices}
              </ScrollView>
            ) : filteredProducts.length === 0 && !catalogPicks.length ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.emptyState}>
                <Image source={EMPTY_SEARCH_IMG} style={styles.emptyImg} contentFit="contain" transition={150} />
                <Text style={styles.emptyTitle}>{t("search.noProducts")}</Text>
                <Text style={styles.emptySubtitle}>{t("search.noProductsSub")}</Text>
                {(!allSelected || categoryFilter !== "all") && (
                  <TouchableOpacity accessibilityRole="button" style={styles.retry} onPress={() => { setMarketplaceFilter("all"); setCategoryFilter("all"); }}>
                    <Text style={styles.retryLabel}>{so ? "Ka saar shaandhaynta" : "Clear filters"}</Text>
                  </TouchableOpacity>
                )}
                {marketChoices}
              </ScrollView>
            ) : (
              <FlatList
                keyboardShouldPersistTaps="handled"
                data={displayRows}
                keyExtractor={(row) => row[0].id}
                contentContainerStyle={styles.grid}
                renderItem={renderRow}
                initialNumToRender={5}
                maxToRenderPerBatch={5}
                windowSize={7}
                removeClippedSubviews
                showsVerticalScrollIndicator={false}
              />
            )}
          </>
        )}
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  keyboardView: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center" },
  tabs: { flexDirection: "row", marginHorizontal: 16, marginBottom: 14, borderBottomWidth: 1, borderColor: COLORS.border },
  tab: { flex: 1, minHeight: 44, borderBottomWidth: 3, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  activeTab: { borderColor: COLORS.primary },
  tabText: { fontSize: 14, fontFamily: FONTS.medium, color: COLORS.gray600 },
  activeTabText: { fontFamily: FONTS.bold, color: COLORS.black },
  pickGrid: { paddingHorizontal: 16, paddingBottom: 36 },
  pickRow: { justifyContent: "space-between", marginTop: 12 },
  pick: { width: "48%" },
  rankError: { fontSize: 13, fontFamily: FONTS.medium, paddingHorizontal: 16, marginBottom: 8, color: COLORS.gray700 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.lg,
    paddingBottom: SPACING.sm,
    gap: SPACING.md,
  },
  searchInput: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.sm,
  },
  input: { flex: 1, minWidth: 0, ...(Platform.OS === "web" && { outlineWidth: 0 }), fontSize: 15, color: COLORS.black, padding: 0 },
  filterBtn: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterBtnActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  alternatives: { width: "100%", maxWidth: 560, gap: 8, marginTop: 34 },
  moreTitle: { marginBottom: 6, fontSize: 17, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -0.4 },
  moreRow: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12, flexDirection: "row", gap: 12, alignItems: "center" },
  moreLogo: { width: 34, height: 34, borderRadius: 9 },
  moreText: { flex: 1, color: COLORS.black, fontFamily: FONTS.medium, fontSize: 14 },
  retry: { minHeight: 44, marginTop: 15, paddingHorizontal: 20, backgroundColor: COLORS.softOrange, borderRadius: 22, flexDirection: "row", alignItems: "center", gap: 8 },
  retryLabel: { color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 14 },
  filterContent: { paddingHorizontal: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.sm },
  chip: {
    justifyContent: "center", minHeight: 44,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.darkSurface, borderColor: COLORS.darkSurface },
  chipText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  chipTextActive: { color: COLORS.white },
  sortPanel: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  sortOption: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  sortOptionActive: { backgroundColor: COLORS.softOrange },
  sortOptionText: { fontSize: 14, fontFamily: FONTS.medium, color: COLORS.black },
  sortOptionTextActive: { color: COLORS.primary, fontFamily: FONTS.bold },
  resultRow: {
    marginTop: 12, flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  resultText: { fontSize: 12, color: COLORS.textSecondary, fontFamily: FONTS.medium },
  aiChipIdle: {
    marginLeft: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  aiChipOn: { backgroundColor: COLORS.primary },
  aiChipText: { fontSize: 11, fontFamily: FONTS.bold },
  grid: {
    paddingBottom: 40,
  },
  retryCatalog: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 42, paddingHorizontal: SPACING.lg },
  emptyState: {
    flexGrow: 1, paddingTop: 28, paddingBottom: 36,
    alignItems: "center",
    paddingHorizontal: SPACING.xxl,
  },
  emptyImg: { width: 120, height: 120, marginBottom: SPACING.md },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: SPACING.sm },
  emptySubtitle: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center" },
});
