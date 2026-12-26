import { GlassPressable, GlassFace } from "@/components/ui/Glass";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  FlatList,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { FadeIn } from "@/components/animations/FadeIn";
import { TopPicks } from "@/components/home/SavedPicks";
import { PopularPicks } from "@/components/home/PopularPicks";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bell, Globe, Camera, CloudOff, FolderSearch, ShoppingBag, Search as SearchIcon } from "lucide-react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { OrangeCampaigns } from "@/components/home/OrangeCampaigns";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useAuthStore } from "@/store/auth";
import { useStaffStore } from "@/store/staff";
import { useI18n } from "@/lib/i18n";
import { UnreadCount } from "@/components/UnreadCount";
import { ProductCard } from "@/components/home/ProductCard";
import { StaffEntryBanner } from "@/components/staff/StaffEntryBanner";
import { CategoryChips } from "@/components/home/CategoryChips";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { categoryLabel, filterProductsByCategory } from "@/api/categories";
import { WhatsAppCard } from "@/components/home/WhatsAppCard";
import { TrendingRow, TrendingRowSkeleton } from "@/components/home/TrendingRow";
import { ProductCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { SHOP_WIDTH, TabWash } from "@/components/home/TabCanvas";
import { useDockInset } from "@/components/ui/dockMetrics";
import { getProducts, isBackendOnline } from "@/db";
import { getTrendingFeed, type TrendingItem, type TrendingStatus } from "@/api/trending";
import { MarketStrip } from "@/components/home/MarketStrip";
import type { Product } from "@/types";

/** Keep one vertical list and preserve product order as a tablet rotates. */
function chunkRows(products: Product[], columns: number): Product[][] {
  const rows: Product[][] = [];
  for (let i = 0; i < products.length; i += columns) rows.push(products.slice(i, i + columns));
  return rows;
}

export default function HomeTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const initFromProfile = useStaffStore(s => s.initFromProfile);

  // Initialize staff mode when user loads
  React.useEffect(() => {
    // Role will be set by auth store when profile loads
    const staffRole = user?.role || null;
    initFromProfile(staffRole);
  }, [user?.role, initFromProfile]);
  const { t, locale, setLocale } = useI18n();
  const { height: viewportHeight, width, fontScale } = useWindowDimensions();
  const dockInset = useDockInset();
  const viewportWidth = Math.min(SHOP_WIDTH, width - insets.left - insets.right);
  const wide = viewportWidth >= 700 && fontScale <= 1.2;
  const compact = viewportHeight <= 620;
  const columns = fontScale > 1.25 ? 2 : viewportWidth >= 820 ? 4 : viewportWidth >= 610 ? 3 : 2;
  const [campaignVisible, setCampaignVisible] = useState(true);
  // Chip selection is a REAL category id now (uuid from `categories`, or
  // `text:<key>` for the fallback vocabulary), no longer one of ten hardcoded
  // strings that matched almost no product.
  const [selectedCategory, setSelectedCategory] = useState("all");
  // Real unread count — same source the tab badge polls in (tabs)/_layout.
  // Guests have no notifications, so they see nothing.
  const notifCount = React.useContext(UnreadCount);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // An empty catalog from a device that could NOT reach the backend is a
  // failure with a retry button, not "the shop has nothing".
  const [catalogUnreachable, setCatalogUnreachable] = useState(false);

  // ── The shelf: staff picks, then the live event ranking, then marketplace sales ──
  const [trendingItems, setTrendingItems] = useState<TrendingItem[]>([]);
  const [trendingStatus, setTrendingStatus] = useState<TrendingStatus>("unavailable");
  // Where each card came from, so the heading can describe the shelf honestly.
  const [trendingMix, setTrendingMix] = useState({ pinned: 0, behaviour: 0, bestseller: 0 });
  const [trendingLoading, setTrendingLoading] = useState(true);
  // Engagement only counts once the row is on screen (see TrendingRow).
  const [trendingOnScreen, setTrendingOnScreen] = useState(false);
  const trendingBox = useRef({ top: 0, height: 0 });
  const hasScrolledRef = useRef(false);

  const loadProducts = useCallback(async (force = false) => {
    setError(false);
    try {
      const data = await getProducts(force);
      setProducts(data);
      if (data.length === 0) {
        // Distinguish "the catalog is empty" from "nothing answered".
        let online = true;
        try {
          online = await isBackendOnline();
        } catch {
          online = false;
        }
        setCatalogUnreachable(!online);
      } else {
        setCatalogUnreachable(false);
      }
    } catch (e) {
      console.warn("[home] products failed", e);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTrending = useCallback(async (force = false) => {
    try {
      const feed = await getTrendingFeed({ force });
      setTrendingItems(feed.items);
      setTrendingStatus(feed.status);
      setTrendingMix({
        pinned: feed.pinnedCount,
        behaviour: feed.behaviourCount,
        bestseller: feed.bestsellerCount,
      });
    } catch (e) {
      console.warn("[home] trending feed failed", e);
      // A trending feed must never be why home failed to render.
      setTrendingStatus("unavailable");
    } finally {
      setTrendingLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
    loadTrending();
  }, [loadProducts, loadTrending]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // skip cache, pull fresh from Supabase
    await Promise.all([loadProducts(true), loadTrending(true)]);
    setRefreshing(false);
  }, [loadProducts, loadTrending]);

  /**
   * Marks the trending section as seen so the cards may report real views.
   * Once set it stays set — the dedupe that prevents repeats lives in
   * TrendingRow and the 60s throttle lives in record_product_event.
   */
  const onHomeScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = e.nativeEvent.contentOffset.y;
      const inView = offset < insets.top + (wide ? 86 : 125) + Math.min((viewportWidth - 32) / 1.98, 310);
      if (campaignVisible !== inView) setCampaignVisible(inView);
      if (Math.abs(offset) > 4) hasScrolledRef.current = true;
      if (trendingOnScreen) return;
      const { top, height } = trendingBox.current;
      if (!top || !height) return;
      const y = e.nativeEvent.contentOffset.y;
      const overlap = Math.min(top + height, y + viewportHeight) - Math.max(top, y);
      if (overlap > Math.min(height * 0.5, 120)) setTrendingOnScreen(true);
    },
    [trendingOnScreen, viewportHeight, viewportWidth, insets.top, campaignVisible, wide],
  );

  /**
   * Home opens at scroll offset 0, so a section already inside the viewport is
   * genuinely seen — and nothing would ever say so, because a customer who
   * never scrolls produces no scroll event. Without this the trending feed
   * could never gather its first views.
   */
  const onTrendingLayout = useCallback(
    (y: number, height: number) => {
      trendingBox.current = { top: y, height };
      if (!trendingOnScreen && !hasScrolledRef.current && y < viewportHeight - 120) {
        setTrendingOnScreen(true);
      }
    },
    [trendingOnScreen, viewportHeight],
  );

  // Real categories: table rows with honest counts; falls back to the texts
  // the cached catalog actually carries if the table read has nothing.
  // With no catalog, the category rail can still open bundled sourcing ideas.
  const useSourcingIdeas = !loading && products.length === 0;
  const browse = useBrowseCategories(products, useSourcingIdeas);

  // Memoized: the 200-item filter+sort must not re-run on every render
  // (refresh spinners, notif polling, trending state…) — only when the
  // inputs actually change.
  const catalogBySales = useMemo(
    () =>
      filterProductsByCategory(products, browse.categories, selectedCategory)
        .slice()
        .sort((a, b) => b.sales_count - a.sales_count),
    [products, browse.categories, selectedCategory],
  );

  // The virtualized list recuts rows only when the catalog or column count changes.
  const gridRows = useMemo(() => chunkRows(catalogBySales, columns), [catalogBySales, columns]);

  const selectedBrowseCat =
    selectedCategory !== "all" ? (browse.categories.find((c) => c.id === selectedCategory) ?? null) : null;

  // Nothing to show and nothing honest to say → the section disappears rather
  // than leaving a broken spinner or an empty card.
  const showTrendingSection = trendingLoading || trendingItems.length > 0;

  /**
   * What the shelf actually IS, in the customer's language. Calling a staff-picked
   * list "Trending this week" would sell our own choice as demand, and the ledger
   * is empty in production today, so the heading follows the mix the feed reported:
   * behaviour present → trending; picks only → picked for you; marketplace sales
   * only → popular on the Chinese marketplaces (which is where that number lives).
   */
  const trendingHeading = (() => {
    const { pinned, behaviour, bestseller } = trendingMix;
    const isSo = locale === "so";
    if (behaviour > 0) {
      return {
        title: isSo ? "Alaabta ugu caansan toddobaadkan" : "Trending this week",
        caption:
          pinned > 0
            ? isSo
              ? `${pinned} aan soo xulnay · inta kalena waxa lagu darajeyay daawashada dhabta ah`
              : `${pinned} picked by our team · the rest ranked by real views and carts`
            : isSo
              ? "Waxa lagu darajeyay daawashada iyo kartan dhabta ah"
              : "Ranked by real views and carts this week",
      };
    }
    if (pinned > 0) {
      return {
        title: isSo ? "Waxa kuu soo xulnay" : "Picked for you",
        caption: isSo
          ? "Kooxda ChinaSuuq ayaa soo xushay — maaha darajaada caan-nimada"
          : "Chosen by the ChinaSuuq team — not a popularity ranking",
      };
    }
    if (bestseller > 0) {
      return {
        title: isSo ? "Caan ka ah suuqyada Shiinaha" : "Popular on the Chinese marketplaces",
        caption: isSo
          ? "Tirada la iibiyay suuqyada Shiinaha, maaha ChinaSuuq"
          : "Units sold on the Chinese marketplaces, not on ChinaSuuq",
      };
    }
    return {
      title: isSo ? "Alaabta ugu caansan toddobaadkan" : "Trending this week",
      caption: "",
    };
  })();

  /**
   * The grid's own states, rendered as ListEmptyComponent so they sit INSIDE
   * the virtualised list and pull-to-refresh keeps working over them:
   *  loading → skeleton (never a spinner for a grid),
   *  failed read → retry,
   *  0-match category → "this shelf is empty" + browse-all (reads as 0, per
   *  the count on its chip — NOT the old auto-fallback that silently ignored
   *  the filter the customer just chose),
   *  empty catalog → friendly empty + retry.
   */
  const renderGridEmpty = useCallback(() => {
    if (loading) {
      return (
        <View style={styles.gridEmptyWrap}>
          <View style={styles.skeletonRow}>
            <ProductCardSkeleton />
            <ProductCardSkeleton />
          </View>
          <View style={styles.skeletonRow}>
            <ProductCardSkeleton />
            <ProductCardSkeleton />
          </View>
        </View>
      );
    }
    if (error || catalogUnreachable) {
      return (
        <View style={styles.sectionFallback}>
          <CloudOff color={COLORS.primaryDark} size={34} style={styles.fallbackIcon} />
          <Text style={styles.fallbackTitle}>
            {locale === "en" ? "Couldn't load the catalog" : "Kataloogga lama soo dejin karin"}
          </Text>
          <Text style={styles.fallbackSubtitle}>
            {locale === "en"
              ? "Check your connection or browse the saved sourcing ideas above."
              : "Hubi internetkaaga ama eeg fikradaha alaabta ee kor ku kaydsan."}
          </Text>
          <GlassPressable tone="primary"
            style={styles.retryButton}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              loadProducts(true);
            }}
          >
            <Text style={styles.retryButtonText}>{locale === "en" ? "Try again" : "Isku day mar kale"}</Text>
          </GlassPressable>
        </View>
      );
    }
    if (selectedBrowseCat && catalogBySales.length === 0) {
      return (
        <View style={styles.sectionFallback}>
          <FolderSearch color={COLORS.primaryDark} size={34} style={styles.fallbackIcon} />
          <Text style={styles.fallbackTitle}>
            {locale === "en"
              ? `Nothing in ${categoryLabel(selectedBrowseCat, locale)} yet`
              : `Weli alaab ma jiro ${categoryLabel(selectedBrowseCat, locale)}`}
          </Text>
          <Text style={styles.fallbackSubtitle}>
            {locale === "en"
              ? "Try another category or browse all products."
              : "Dooro qayb kale ama eeg alaabta oo dhan."}
          </Text>
          <GlassPressable tone="primary"
            style={styles.retryButton}
            onPress={() => {
              void Haptics.selectionAsync();
              setSelectedCategory("all");
            }}
          >
            <Text style={styles.retryButtonText}>
              {locale === "en" ? "Browse all products" : "Eeg alaabta oo dhan"}
            </Text>
          </GlassPressable>
        </View>
      );
    }
    return (
      <View style={styles.sectionFallback}>
        <ShoppingBag color={COLORS.primaryDark} size={34} style={styles.fallbackIcon} />
        <Text style={styles.fallbackTitle}>
          {locale === "en" ? "Looking for something else?" : "Ma raadinaysaa alaab kale?"}
        </Text>
        <Text style={styles.fallbackSubtitle}>
          {locale === "en"
            ? "Paste a product link or search by photo to request a quote."
            : "Geli isku xirka badeecadda ama ku raadi sawir si aad u codsato qiime."}
        </Text>
        <GlassPressable tone="primary"
          style={styles.retryButton}
          onPress={() => router.push("/search")}
        >
          <Text style={styles.retryButtonText}>{locale === "en" ? "Search" : "Raadi"}</Text>
        </GlassPressable>
      </View>
    );
  }, [loading, error, catalogUnreachable, selectedBrowseCat, catalogBySales.length, locale, loadProducts, router]);

  const renderHeader = useCallback(
    () => (
      <View>
        {/* Staff Entry Banner */}
        <StaffEntryBanner />

        <View style={[styles.masthead, compact && styles.shortMasthead]}>
          <View style={[styles.toolbar, wide && styles.toolbarWide]}>
            <View style={[styles.header, wide && styles.headerWide]}>
              <Text style={styles.wordmark} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.25}>
                China<Text style={styles.orange}>Suuq</Text>
              </Text>
              <GlassPressable
                style={styles.language}
                accessibilityRole="button"
                accessibilityLabel={locale === "en" ? "Soomaali" : "English"}
                onPress={() => void setLocale(locale === "en" ? "so" : "en")}
              >
                <Globe size={16} color={COLORS.black} />
                <Text style={styles.langCode}>{locale.toUpperCase()}</Text>
              </GlassPressable>
              <GlassPressable
                style={styles.notifButton}
                accessibilityRole="button"
                accessibilityLabel={locale === "en" ? "Notifications" : "Ogeysiisyada"}
                onPress={() => {
                  void Haptics.selectionAsync();
                  router.push("/notifications");
                }}
              >
                <Bell size={20} color={COLORS.black} />
                {notifCount > 0 && (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>{notifCount > 99 ? "99+" : notifCount}</Text>
                  </View>
                )}
              </GlassPressable>
            </View>
            <View style={[styles.searchBar, wide && styles.searchWide, compact && styles.searchCompact]}>
              <GlassFace radius={19} />
              <TouchableOpacity
                style={[styles.searchInput, compact && styles.inputCompact]}
                accessibilityRole="button"
                onPress={() => router.push("/search")}
              >
                <SearchIcon size={18} color={COLORS.gray500} />
                <Text numberOfLines={1} style={styles.searchPlaceholder}>
                  {locale === "en" ? "Search or paste a link" : "Raadi ama geli link"}
                </Text>
              </TouchableOpacity>
              <GlassPressable tone="primary"
                style={styles.searchAction}
                accessibilityRole="button"
                accessibilityLabel={locale === "en" ? "Find by photo" : "Sawir ku raadi"}
                onPress={() => router.push({ pathname: "/search", params: { photo: "1" } })}
              >
                <Camera size={21} color={COLORS.black} />
              </GlassPressable>
            </View>
          </View>
          <FadeIn fromY={8} duration={320}>
            <OrangeCampaigns pageWidth={viewportWidth} so={locale === "so"} city={user?.city} visible={campaignVisible} />
          </FadeIn>
        </View>
        <View style={[styles.marketRow, compact && styles.marketRowCompact]}>
          <MarketStrip
            inline={wide}
            onSelect={(market) => router.push({ pathname: "/search", params: { marketplace: market } })}
          />
        </View>
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {locale === "en" ? "Shop by category" : "Qaybaha alaabta"}
            </Text>
            <TouchableOpacity hitSlop={11} onPress={() => router.push("/(tabs)/markets")} accessibilityRole="button">
              <Text style={styles.seeAll}>{locale === "en" ? "All markets" : "Suuqyada"}</Text>
            </TouchableOpacity>
          </View>
          <CategoryChips
            categories={browse.categories}
            selected={selectedCategory}
            onSelect={(id) => {
              if (useSourcingIdeas) {
                router.push(id === "all" ? "/(tabs)/categories" : { pathname: "/search", params: { category: id } });
              } else {
                setSelectedCategory(id);
              }
            }}
            totalCount={products.length}
          />
        </View>

        {useSourcingIdeas ? <TopPicks /> : selectedCategory === "all" && <PopularPicks products={products} columns={columns} />}

        {/* ── Trending this week — real photos, one-tap add ── */}
        {showTrendingSection && (
          <View
            style={styles.section}
            onLayout={(e) => onTrendingLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
          >
            <View style={styles.sectionHeader}>
              <View style={styles.sectionHeadingText}>
                <Text style={styles.sectionTitle}>{trendingHeading.title}</Text>
                {trendingHeading.caption !== "" && (
                  <Text style={styles.sectionCaption}>{trendingHeading.caption}</Text>
                )}
              </View>
              <TouchableOpacity accessibilityRole="button" hitSlop={11} onPress={() => router.push("/search")}>
                <Text style={styles.seeAll}>{t("home.seeAll")}</Text>
              </TouchableOpacity>
            </View>

            {trendingLoading ? (
              <TrendingRowSkeleton />
            ) : (
              <TrendingRow
                items={trendingItems}
                active={trendingOnScreen}
                stale={trendingStatus === "cache"}
              />
            )}
          </View>
        )}

        {/* ── Product Grid header (the grid itself is the list body) ── */}
        {!useSourcingIdeas && <View style={{ marginBottom: 4 }}>
          <View style={styles.sectionHeader}>
            {/* "Trending" belongs to the event-ranked row above; this grid is
                the catalog itself, ordered by the sales the marketplace shows. */}
            <View style={styles.gridHeaderLeft}>
              <Text style={styles.sectionTitle}>{locale === "en" ? "Browse products" : "Eeg Alaabta"}</Text>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>
                  {loading ? "…" : `${catalogBySales.length} ${locale === "en" ? "items" : "alaab"}`}
                </Text>
              </View>
            </View>
            <TouchableOpacity accessibilityRole="button" hitSlop={11} onPress={() => router.push("/search")}>
              <Text style={styles.seeAll}>{t("home.seeAll")}</Text>
            </TouchableOpacity>
          </View>
        </View>}
      </View>
    ),
    [
      useSourcingIdeas,
      locale,
      setLocale,
      campaignVisible,
      viewportWidth,
      compact,
      wide,
      columns,
      user?.city,
      notifCount,
      router,
      t,
      showTrendingSection,
      trendingLoading,
      trendingItems,
      trendingStatus,
      trendingOnScreen,
      onTrendingLayout,
      browse.categories,
      selectedCategory,
      products,
      catalogBySales.length,
      loading,
    ],
  );

  const renderItem = useCallback(
    ({ item }: { item: Product[] }) => (
      <View style={[styles.gridRow, { columnGap: columns === 2 ? "3%" : "2%" }]}>
        {item.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            columns={columns}
            onPress={() => router.push(`/product/${product.id}`)}
          />
        ))}
      </View>
    ),
    [router, columns],
  );

  const keyExtractor = useCallback((row: Product[]) => row[0]?.id ?? "row", []);

  return (
    <ErrorBoundary>
      <View style={{ flex: 1, backgroundColor: COLORS.white, paddingLeft: insets.left, paddingRight: insets.right }}>
        <TabWash white />
        {/*
         * ONE FlatList: every long list is virtualised (a 200-item catalog
         * mounts visible rows only) while pull-to-refresh, the trending
         * on-screen detection and the section layout ride on it unchanged —
         * the ScrollView alternative kept mounting all 200 cards eagerly.
         */}
        <FlatList
          style={styles.container}
          contentContainerStyle={{
            paddingTop: insets.top,
            paddingBottom: dockInset + 16,
          }}
          showsVerticalScrollIndicator={false}
          data={gridRows}
          ListHeaderComponent={renderHeader()}
          ListEmptyComponent={renderGridEmpty}
          ListFooterComponent={
            <View style={styles.section}>
              <WhatsAppCard />
            </View>
          }
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          onScroll={onHomeScroll}
          scrollEventThrottle={64}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          removeClippedSubviews
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
        />

      </View>
    </ErrorBoundary>
  );
}

// ─── Styles ──────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, width: "100%", maxWidth: SHOP_WIDTH, alignSelf: "center" },
  masthead: { paddingTop: 10 },
  shortMasthead: { paddingTop: 6 },
  toolbar: { marginHorizontal: SPACING.lg },
  toolbarWide: { flexDirection: "row", alignItems: "center", gap: 16, paddingTop: 6, paddingBottom: 18 },
  headerWide: { marginBottom: 0, width: 276 },
  searchWide: { flex: 1, marginBottom: 0 },
  searchCompact: { marginBottom: 10 },
  inputCompact: { minHeight: 48 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 9 },
  wordmark: { flex: 1, fontFamily: FONTS.bold, fontSize: 28, letterSpacing: -1.7, color: COLORS.black },
  orange: { color: COLORS.primary },
  language: {
    height: 44,
    borderRadius: 22,
    minWidth: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  langCode: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.black },
  notifButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  notifBadge: {
    position: "absolute",
    top: -2,
    right: -3,
    minWidth: 19,
    paddingHorizontal: 4,
    height: 19,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  notifBadgeText: {
    fontSize: 9,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  // Search
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    borderRadius: 20,
    shadowColor: "#B55B1D",
    shadowOpacity: 0.09,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
    backgroundColor: COLORS.white,
    paddingRight: 5,
    borderWidth: 1,
    borderColor: "#FFD5AF",
  },
  searchInput: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    gap: 9,
    paddingHorizontal: 13,
    alignItems: "center",
  },
  searchPlaceholder: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary },
  searchAction: {
    height: 44,
    width: 44,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primary,
  },
  // Sections
  section: {
    marginBottom: SPACING.xl,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  gridHeaderLeft: {
    flex: 1,
    marginRight: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  countPill: {
    backgroundColor: COLORS.softOrange,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  countPillText: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
  },
  sectionTitle: {
    fontSize: 19,
    letterSpacing: -0.7,
    flexShrink: 1,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  sectionHeadingText: {
    flex: 1,
    paddingRight: SPACING.sm,
    gap: 2,
  },
  sectionCaption: {
    fontSize: 11.5,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
    lineHeight: 15,
  },
  seeAll: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
  },
  // Marketplace shortcuts — real icons
  marketRow: { marginTop: 14, marginBottom: 22 },
  marketRowCompact: { marginTop: 10, marginBottom: 14 },
  gridRow: { flexDirection: "row", paddingHorizontal: SPACING.lg },
  skeletonRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
  },
  gridEmptyWrap: {
    paddingTop: 0,
  },
  // Fallback states
  sectionFallback: {
    marginHorizontal: SPACING.lg,
    paddingVertical: SPACING.xxl,
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  fallbackIcon: { marginBottom: SPACING.md },
  fallbackTitle: {
    fontSize: 16,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    marginBottom: SPACING.xs,
    textAlign: "center",
  },
  fallbackSubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    paddingHorizontal: SPACING.lg,
  },
  retryButton: {
    marginTop: SPACING.lg,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm + 2,
  },
  retryButtonText: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
});
