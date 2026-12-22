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
import { PopularPicks } from "@/components/home/PopularPicks";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Bell, Globe, Camera, Search as SearchIcon } from "lucide-react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { OrangeCampaigns } from "@/components/home/OrangeCampaigns";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useAuthStore } from "@/store/auth";
import { useStaffStore } from "@/store/staff";
import { useI18n } from "@/lib/i18n";
import { ProductCard } from "@/components/home/ProductCard";
import { StaffEntryBanner } from "@/components/staff/StaffEntryBanner";
import { CategoryChips } from "@/components/home/CategoryChips";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { categoryLabel, filterProductsByCategory } from "@/api/categories";
import { WhatsAppCard } from "@/components/home/WhatsAppCard";
import { TrendingRow, TrendingRowSkeleton } from "@/components/home/TrendingRow";
import { ProductCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { FloatingCartButton } from "@/components/cart/FloatingCartButton";
import { EmptyState } from "@/components/EmptyState";
import { getProducts, getUnreadNotificationCount, isBackendOnline } from "@/db";
import { getTrendingFeed, type TrendingItem, type TrendingStatus } from "@/api/trending";
import { MarketLogo, markets, names } from "@/components/home/SearchMarkets";
import type { Product } from "@/types";

/** Two ProductCards per virtualised row — the same chunked-row pattern the
 *  search screen proved out, so a 200-product catalog mounts ~visible rows,
 *  not 200 cells, inside one FlatList that keeps pull-to-refresh. */
function chunkRows(products: Product[]): Product[][] {
  const rows: Product[][] = [];
  for (let i = 0; i < products.length; i += 2) rows.push(products.slice(i, i + 2));
  return rows;
}

export default function HomeTab() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { initFromProfile } = useStaffStore();

  // Initialize staff mode when user loads
  React.useEffect(() => {
    // Role will be set by auth store when profile loads
    const staffRole = user?.role || null;
    initFromProfile(staffRole);
  }, [user?.role]);
  const { t, locale, setLocale } = useI18n();
  const { height: viewportHeight, width: viewportWidth } = useWindowDimensions();
  const [campaignVisible, setCampaignVisible] = useState(true);
  // Chip selection is a REAL category id now (uuid from `categories`, or
  // `text:<key>` for the fallback vocabulary), no longer one of ten hardcoded
  // strings that matched almost no product.
  const [selectedCategory, setSelectedCategory] = useState("all");
  // Real unread count — same source the tab badge polls in (tabs)/_layout.
  // Guests have no notifications, so they see nothing.
  const [notifCount, setNotifCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // An empty catalog from a device that could NOT reach the backend is a
  // failure with a retry button, not "the shop has nothing".
  const [catalogUnreachable, setCatalogUnreachable] = useState(false);

  useEffect(() => {
    if (!user?.id) {
      setNotifCount(0);
      return;
    }
    let cancelled = false;
    getUnreadNotificationCount(user.id)
      .then((n) => {
        if (!cancelled) setNotifCount(n);
      })
      .catch(() => {
        if (!cancelled) setNotifCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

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
      const inView = offset < insets.top + 125 + Math.min((viewportWidth - 32) / 1.98, 310);
      if (campaignVisible !== inView) setCampaignVisible(inView);
      if (Math.abs(offset) > 4) hasScrolledRef.current = true;
      if (trendingOnScreen) return;
      const { top, height } = trendingBox.current;
      if (!top || !height) return;
      const y = e.nativeEvent.contentOffset.y;
      const overlap = Math.min(top + height, y + viewportHeight) - Math.max(top, y);
      if (overlap > Math.min(height * 0.5, 120)) setTrendingOnScreen(true);
    },
    [trendingOnScreen, viewportHeight, viewportWidth, insets.top, campaignVisible],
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
  const browse = useBrowseCategories(products);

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

  // Virtualised payload: rows of two cards, computed once per input change.
  const gridRows = useMemo(() => chunkRows(catalogBySales), [catalogBySales]);

  const selectedBrowseCat =
    selectedCategory !== "all" ? (browse.categories.find((c) => c.id === selectedCategory) ?? null) : null;

  // Nothing to show and nothing honest to say → the section disappears rather
  // than leaving a broken spinner or an empty card.
  const showTrendingSection = trendingLoading || trendingItems.length > 0 || trendingStatus === "empty";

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
          <Text style={styles.fallbackEmoji}>⚠️</Text>
          <Text style={styles.fallbackTitle}>
            {locale === "en" ? "Couldn't load the catalog" : "Kataloogga lama soo dejin karin"}
          </Text>
          <Text style={styles.fallbackSubtitle}>
            {locale === "en"
              ? "The store didn't answer — what you see below is saved data. Pull down or tap retry."
              : "Dukanka kama uusan jawaabin — waxa aad aragto hoose waa xog la keydiyay. Hoos u jiid ama riig isku day mar kale."}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              loadProducts(true);
            }}
          >
            <Text style={styles.retryButtonText}>{locale === "en" ? "Try again" : "Isku day mar kale"}</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (selectedBrowseCat && catalogBySales.length === 0) {
      return (
        <View style={styles.sectionFallback}>
          <Text style={styles.fallbackEmoji}>🗂️</Text>
          <Text style={styles.fallbackTitle}>
            {locale === "en"
              ? `Nothing in ${categoryLabel(selectedBrowseCat, locale)} yet`
              : `Weli alaab ma jiro ${categoryLabel(selectedBrowseCat, locale)}`}
          </Text>
          <Text style={styles.fallbackSubtitle}>
            {locale === "en"
              ? "This shelf is empty (its chip shows 0). Browse everything else instead."
              : "Safka waxba kuma jiro (chip-kiisu 0 ayuu muujinayaa). Eeg dhammaan alaabta."}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            activeOpacity={0.8}
            onPress={() => {
              void Haptics.selectionAsync();
              setSelectedCategory("all");
            }}
          >
            <Text style={styles.retryButtonText}>
              {locale === "en" ? "Browse all products" : "Eeg alaabta oo dhan"}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.sectionFallback}>
        <Text style={styles.fallbackEmoji}>🛍️</Text>
        <Text style={styles.fallbackTitle}>
          {locale === "en" ? "No products yet" : "Weli alaab lama helin"}
        </Text>
        <Text style={styles.fallbackSubtitle}>
          {locale === "en"
            ? "New products will appear here once the catalog is loaded."
            : "Alaabta cusub ayaa halkan ka muuqan doonta marka katalooggu shubo."}
        </Text>
        <TouchableOpacity
          style={styles.retryButton}
          activeOpacity={0.8}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            loadProducts(true);
          }}
        >
          <Text style={styles.retryButtonText}>{locale === "en" ? "Try again" : "Isku day mar kale"}</Text>
        </TouchableOpacity>
      </View>
    );
  }, [loading, error, catalogUnreachable, selectedBrowseCat, catalogBySales.length, locale, loadProducts]);

  const renderHeader = useCallback(
    () => (
      <View>
        {/* Staff Entry Banner */}
        <StaffEntryBanner />

        <LinearGradient colors={["#FFF0DE", "#FFFBF7", "#FFFFFF"]} style={styles.masthead}>
          <View style={styles.header}>
            <Text style={styles.wordmark} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.25}>
              China<Text style={styles.orange}>Suuq</Text>
            </Text>
            <TouchableOpacity
              style={styles.language}
              accessibilityRole="button"
              accessibilityLabel={locale === "en" ? "Soomaali" : "English"}
              onPress={() => void setLocale(locale === "en" ? "so" : "en")}
            >
              <Globe size={16} color={COLORS.black} />
              <Text style={styles.langCode}>{locale.toUpperCase()}</Text>
            </TouchableOpacity>
            <TouchableOpacity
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
            </TouchableOpacity>
          </View>
          <View style={styles.searchBar}>
            <TouchableOpacity
              style={styles.searchInput}
              accessibilityRole="button"
              onPress={() => router.push("/search")}
            >
              <SearchIcon size={18} color={COLORS.gray500} />
              <Text numberOfLines={1} style={styles.searchPlaceholder}>
                {locale === "en" ? "Search or paste a link" : "Raadi ama geli link"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.searchAction}
              accessibilityRole="button"
              accessibilityLabel={locale === "en" ? "Find by photo" : "Sawir ku raadi"}
              onPress={() => router.push({ pathname: "/search", params: { photo: "1" } })}
            >
              <Camera size={19} color="white" />
            </TouchableOpacity>
          </View>
          <OrangeCampaigns so={locale === "so"} city={user?.city} visible={campaignVisible} />
        </LinearGradient>
        <View style={styles.marketRow}>
          {markets.map((market) => (
            <TouchableOpacity
              key={market}
              style={styles.marketCard}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={names[market]}
              onPress={() => {
                void Haptics.selectionAsync();
                router.push({ pathname: "/search", params: { marketplace: market } });
              }}
            >
              <MarketLogo market={market} size={37} />
              <Text
                style={[styles.marketName, viewportWidth < 356 && styles.compactMarketName]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {names[market]}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {locale === "en" ? "Shop by category" : "Qaybaha alaabta"}
            </Text>
            <TouchableOpacity onPress={() => router.push("/(tabs)/markets")} accessibilityRole="button">
              <Text style={styles.seeAll}>{locale === "en" ? "All markets" : "Suuqyada"}</Text>
            </TouchableOpacity>
          </View>
          <CategoryChips
            categories={browse.categories}
            selected={selectedCategory}
            onSelect={setSelectedCategory}
            totalCount={products.length}
          />
        </View>

        {selectedCategory === "all" && <PopularPicks products={products} />}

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
              <TouchableOpacity onPress={() => router.push("/search")}>
                <Text style={styles.seeAll}>{t("home.seeAll")}</Text>
              </TouchableOpacity>
            </View>

            {trendingLoading ? (
              <TrendingRowSkeleton />
            ) : trendingItems.length > 0 ? (
              <TrendingRow
                items={trendingItems}
                active={trendingOnScreen}
                stale={trendingStatus === "cache"}
              />
            ) : (
              <EmptyState
                compact
                title={locale === "en" ? "Nothing is trending yet" : "Wali ma jiro alaab Trending ah"}
                subtitle={
                  locale === "en"
                    ? "Once customers start looking at products, the most-wanted items this week appear here."
                    : "Marka macmiilku bilaabo in uu alaab eego, alaabta ugu caansan toddobaadkan ayaa halkan ka muuqan doonta."
                }
              />
            )}
          </View>
        )}

        {/* ── Product Grid header (the grid itself is the list body) ── */}
        <View style={{ marginBottom: 4 }}>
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
            <TouchableOpacity onPress={() => router.push("/search")}>
              <Text style={styles.seeAll}>{t("home.seeAll")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    ),
    [
      locale,
      setLocale,
      campaignVisible,
      viewportWidth,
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
      <View style={styles.gridRow}>
        {item.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            onPress={() => router.push(`/product/${product.id}`)}
          />
        ))}
        {/* Keeps an odd trailing card left-aligned exactly where the second
            column would have started. */}
        {item.length === 1 ? <View style={styles.gridOddSpacer} /> : null}
      </View>
    ),
    [router],
  );

  const keyExtractor = useCallback((row: Product[]) => row[0]?.id ?? "row", []);

  return (
    <ErrorBoundary>
      <View style={{ flex: 1 }}>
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
            paddingBottom: 100,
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

        <FloatingCartButton />
      </View>
    </ErrorBoundary>
  );
}

// ─── Styles ──────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },
  masthead: { paddingTop: 10 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 8, marginBottom: 9 },
  wordmark: { flex: 1, fontFamily: FONTS.bold, fontSize: 28, letterSpacing: -1.7, color: COLORS.black },
  orange: { color: COLORS.primary },
  language: {
    height: 40,
    minWidth: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  langCode: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.black },
  notifButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  notifBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  notifBadgeText: {
    fontSize: 9,
    fontFamily: FONTS.bold,
    color: COLORS.white,
  },
  // Search
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginBottom: 14,
    borderRadius: 18,
    backgroundColor: COLORS.white,
    paddingRight: 5,
    borderWidth: 1,
    borderColor: "#FFD5AF",
  },
  searchInput: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    gap: 9,
    paddingHorizontal: 13,
    alignItems: "center",
  },
  searchPlaceholder: { flexShrink: 1, fontFamily: FONTS.regular, fontSize: 14, color: COLORS.textSecondary },
  searchAction: {
    height: 38,
    width: 38,
    borderRadius: 13,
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
  marketRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    marginHorizontal: 11,
    borderBottomColor: COLORS.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 18,
  },
  marketCard: { flex: 1, alignItems: "center", gap: 7 },
  compactMarketName: { fontSize: 9.5, letterSpacing: -0.4 },
  marketName: {
    fontSize: 11,
    maxWidth: "96%",
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    letterSpacing: -0.35,
  },
  // Product grid rows (virtualised: two ProductCards per row)
  gridRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
  },
  gridOddSpacer: { width: "48.5%" },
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
  fallbackEmoji: { fontSize: 48, marginBottom: SPACING.md },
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
    color: COLORS.white,
  },
});
