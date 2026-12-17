import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { type ComponentRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  FlatList,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { UnreadCount } from "@/components/UnreadCount";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Bell, Heart, ChevronDown, MapPin, WifiOff, ShoppingBag, Layers,
  ArrowRight,
  Search as SearchIcon,
} from "lucide-react-native";
import { useRouter, useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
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
import { BrandSignature } from "@/components/ui/BrandSignature";
import { ProductCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { FloatingCartButton } from "@/components/cart/FloatingCartButton";
import { FadeIn } from "@/components/animations/FadeIn";
import { MarketStrip } from "@/components/home/MarketStrip";
import { TopPicks } from "@/components/home/SavedPicks";
import { getProducts, isBackendOnline } from "@/db";
import { getTrendingFeed, type TrendingItem, type TrendingStatus } from "@/api/trending";

import type { Product } from "@/types";

/** Two ProductCards per virtualised row — the same chunked-row pattern the
 *  search screen proved out, so a 200-product catalog mounts ~visible rows,
 *  not 200 cells, inside one FlatList that keeps pull-to-refresh. */
function chunkRows(products: Product[]): Product[][] {
  const rows: Product[][] = [];
  for (let i = 0; i < products.length; i += 2) rows.push(products.slice(i, i + 2));
  return rows;
}

const HERO_BANNERS = [
  {
    id: "markets", route: "/(tabs)/markets",
    title_en: "From China\nto Somalia", title_so: "Shiinaha ilaa\nSoomaaliya",
    subtitle_en: "Explore markets", subtitle_so: "Eeg suuqyada",
    image: require("../../assets/hero/hero1.webp"),
  },
  {
    id: "catalog", route: "/search",
    title_en: "Find your next\nbestseller", title_so: "U soo iibso\ndukaankaaga",
    subtitle_en: "Shop the catalog", subtitle_so: "Eeg alaabta",
    image: require("../../assets/hero/inspection.webp"),
  },
  {
    id: "payment", route: "/profile/payment-methods",
    title_en: "Pay your way", title_so: "Dooro habka\nlacag bixinta",
    subtitle_en: "Payment methods", subtitle_so: "Hababka bixinta",
    image: require("../../assets/hero/hero3.webp"),
  },
] as const;

// ─── Hero Banner Component ─────────────────────────
function HeroBannerCarousel() {
  const { width } = useWindowDimensions();
  const slideWidth = Math.max(Math.min(width, 760) - SPACING.lg * 2, 1);
  const reducedMotion = usePrefersReduceMotion();
  const [paused, setPaused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  // Mirrors activeIndex so the interval tick reads the current slide without
  // making the effect depend on (and restart for) every index change.
  const activeIndexRef = useRef(0);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { locale } = useI18n();
  const router = useRouter();

  useEffect(() => {
    scrollRef.current?.scrollTo({ x: activeIndexRef.current * slideWidth, animated: false });
  }, [slideWidth]);

  // Cleared on blur and restarted on focus so an off-screen tab stops scrolling.
  useFocusEffect(
    useCallback(() => {
      if (paused || reducedMotion) return;
      const interval = setInterval(() => {
        const next = (activeIndexRef.current + 1) % HERO_BANNERS.length;
        activeIndexRef.current = next;
        setActiveIndex(next);
        scrollRef.current?.scrollTo({ x: next * slideWidth, animated: true });
      }, 6500);
      return () => clearInterval(interval);
    }, [paused, reducedMotion, slideWidth])
  );

  return (
    <View style={styles.heroWrap}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => setPaused(true)}
        onMomentumScrollEnd={(e) => {
          const idx = Math.max(0, Math.min(HERO_BANNERS.length - 1, Math.round(e.nativeEvent.contentOffset.x / slideWidth)));
          activeIndexRef.current = idx;
          setActiveIndex(idx);
        }}
      >
        {HERO_BANNERS.map((b) => (
          <TouchableOpacity
            key={b.id}
            accessibilityRole="button"
            accessibilityLabel={locale === "en" ? b.title_en : b.title_so}
            activeOpacity={0.9}
            style={[styles.heroSlide, { width: slideWidth }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push(b.route);
            }}
          >
            {/* expo-image, not RN Image: disk cache + transition, same as every
                other photo surface in the app. */}
            <Image
              source={b.image}
              style={styles.heroImg}
              contentFit="cover"
              transition={200}
              cachePolicy="memory-disk"
            />
            <LinearGradient
              colors={["rgba(17,17,17,0.88)", "rgba(17,17,17,0.03)"]}
              start={{ x: 0, y: 0.75 }} end={{ x: 1, y: 0.25 }}
              style={styles.heroGradient}
            />
            <View style={styles.heroOverlay}>
              <Text style={styles.heroTitle} numberOfLines={2} adjustsFontSizeToFit>
                {locale === "en" ? b.title_en : b.title_so}
              </Text>
              <View style={styles.heroLink}>
                <Text style={styles.heroSub}>{locale === "en" ? b.subtitle_en : b.subtitle_so}</Text>
                <ArrowRight color={COLORS.black} size={15} strokeWidth={2.4} />
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <View style={styles.heroDots}>
        {HERO_BANNERS.map((_, i) => (
          <TouchableOpacity key={i} accessibilityRole="button" accessibilityState={{ selected: i === activeIndex }}
            accessibilityLabel={locale === "en" ? `Slide ${i+1}` : `Bogga ${i+1}`}
            style={styles.dotTarget} onPress={() => {
              setPaused(true);
              activeIndexRef.current = i;
              setActiveIndex(i);
              scrollRef.current?.scrollTo({ x: i * slideWidth, animated: !reducedMotion });
            }}>
            <View style={[styles.heroDot, i === activeIndex && styles.heroDotActive]} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

// ─── Home Tab ────────────────────────────────────────────────
export default function HomeTab() {
  const insets = useSafeAreaInsets();
  const { height: SCREEN_H } = useWindowDimensions();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const initFromProfile = useStaffStore(s => s.initFromProfile);

  // Initialize staff mode when user loads
  React.useEffect(() => {
    // Role will be set by auth store when profile loads
    const staffRole = user?.role || null;
    initFromProfile(staffRole);
  }, [user?.role, initFromProfile]);
  const { t, locale } = useI18n();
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
  const onHomeScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Math.abs(e.nativeEvent.contentOffset.y) > 4) hasScrolledRef.current = true;
    if (trendingOnScreen) return;
    const { top, height } = trendingBox.current;
    if (!top || !height) return;
    const y = e.nativeEvent.contentOffset.y;
    const overlap = Math.min(top + height, y + SCREEN_H) - Math.max(top, y);
    if (overlap > Math.min(height * 0.5, 120)) setTrendingOnScreen(true);
  }, [trendingOnScreen, SCREEN_H]);

  /**
   * Home opens at scroll offset 0, so a section already inside the viewport is
   * genuinely seen — and nothing would ever say so, because a customer who
   * never scrolls produces no scroll event. Without this the trending feed
   * could never gather its first views.
   */
  const onTrendingLayout = useCallback((y: number, height: number) => {
    trendingBox.current = { top: y, height };
    if (!trendingOnScreen && !hasScrolledRef.current && y < SCREEN_H - 120) {
      setTrendingOnScreen(true);
    }
  }, [trendingOnScreen, SCREEN_H]);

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
    [products, browse.categories, selectedCategory]
  );

  // Virtualised payload: rows of two cards, computed once per input change.
  const gridRows = useMemo(() => chunkRows(catalogBySales), [catalogBySales]);

  const selectedBrowseCat =
    selectedCategory !== "all"
      ? browse.categories.find((c) => c.id === selectedCategory) ?? null
      : null;

  // Nothing to show and nothing honest to say → the section disappears rather
  // than leaving a broken spinner or an empty card.
  const showTrendingSection =
    trendingLoading || trendingItems.length > 0;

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
              : "Based on views and cart adds",
      };
    }
    if (pinned > 0) {
      return {
        title: isSo ? "Waxa kuu soo xulnay" : "Picked for you",
        caption: isSo
          ? "Kooxda ChinaSuuq ayaa soo xushay"
          : "Selected by the ChinaSuuq team",
      };
    }
    if (bestseller > 0) {
      return {
        title: isSo ? "Caan ka ah suuqyada Shiinaha" : "Marketplace favourites",
        caption: isSo
          ? "Tirada la iibiyay suuqyada Shiinaha, maaha ChinaSuuq"
          : "Based on marketplace sales",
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
          <WifiOff size={30} color={COLORS.gray500} />
          <Text style={styles.fallbackTitle}>
            {locale === "en" ? "Couldn't load the catalog" : "Kataloogga lama soo dejin karin"}
          </Text>
          <Text style={styles.fallbackSubtitle}>
            {locale === "en"
              ? "Check your connection or shop directly in a marketplace."
              : "Hubi internetka ama si toos ah suuqa uga iibso."}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              loadProducts(true);
            }}
          >
            <Text style={styles.retryButtonText}>
              {locale === "en" ? "Try again" : "Isku day mar kale"}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (selectedBrowseCat && catalogBySales.length === 0) {
      return (
        <View style={styles.sectionFallback}>
          <Layers size={30} color={COLORS.gray500} />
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
        <ShoppingBag size={30} color={COLORS.gray500} />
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
          <Text style={styles.retryButtonText}>
            {locale === "en" ? "Try again" : "Isku day mar kale"}
          </Text>
        </TouchableOpacity>
      </View>
    );
  }, [loading, error, catalogUnreachable, selectedBrowseCat, catalogBySales.length, locale, loadProducts]);

  const renderHeader = useCallback(
    () => (
      <View>
        {/* Staff Entry Banner */}
        <StaffEntryBanner />

        {/* ── Clean App Header ── */}
        <View style={styles.header}>
          <BrandSignature compact />
          <TouchableOpacity
            style={styles.destination}
            accessibilityRole="button"
            onPress={() => router.push(user ? "/profile/addresses" : "/profile/shipping-info")}
          >
            <MapPin size={16} color={COLORS.primaryDark} />
            <Text style={styles.city} numberOfLines={1}>
              {user?.city?.trim() || (locale === "so" ? "Soomaaliya" : "Somalia")}
            </Text>
            <ChevronDown size={14} color={COLORS.gray600} />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.notifButton, { marginRight: 6 }]} accessibilityRole="button"
            accessibilityLabel={t("wishlist.title")} onPress={() => router.push("/profile/wishlist")}>
            <Heart size={20} color={COLORS.black} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.notifButton}
            accessibilityRole="button"
            accessibilityLabel={`${t("nav.notifications")} ${notifCount}`}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push("/notifications");
            }}
          >
            <Bell size={22} color={COLORS.black} />
            {notifCount > 0 && (
              <View style={styles.notifBadge}>
                <Text style={styles.notifBadgeText}>{notifCount > 99 ? "99+" : notifCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* ── Search Bar ── */}
        <TouchableOpacity
          style={styles.searchBar}
          accessibilityRole="button"
          activeOpacity={0.8}
          onPress={() => router.push("/search")}
        >
          <SearchIcon size={18} color={COLORS.gray400} />
          <Text style={styles.searchPlaceholder}>
            {locale === "en" ? "Search products" : "Raadi alaab"}
          </Text>
          <View style={styles.searchAction}>
            <ArrowRight size={17} color={COLORS.black} />
          </View>
        </TouchableOpacity>
        {/* ── Hero Banner Carousel ── */}
        <FadeIn><HeroBannerCarousel /></FadeIn>

        <TopPicks />

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{locale === "so" ? "Suuqyada" : "Marketplaces"}</Text>
            <TouchableOpacity accessibilityRole="button" hitSlop={10} onPress={() => router.push("/(tabs)/markets")}>
              <Text style={styles.seeAll}>{locale === "so" ? "Eeg dhammaan" : "View all"}</Text>
            </TouchableOpacity>
          </View>
          <MarketStrip />
        </View>

        {/* ── Trending this week — real photos, one-tap add ── */}
        {showTrendingSection && (
          <View
            style={styles.section}
            onLayout={(e) =>
              onTrendingLayout(e.nativeEvent.layout.y, e.nativeEvent.layout.height)
            }
          >
            <View style={styles.sectionHeader}>
              <View style={styles.sectionHeadingText}>
                <Text style={styles.sectionTitle}>{trendingHeading.title}</Text>
                {trendingHeading.caption !== "" && (
                  <Text style={styles.sectionCaption}>{trendingHeading.caption}</Text>
                )}
              </View>
              <TouchableOpacity onPress={() => router.push({pathname: "/search", params: {tab: "catalog"}})}>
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

        {/* ── Category filter chips — the REAL categories, with counts ── */}
        {browse.categories.length > 0 && <View style={styles.section}>
          <CategoryChips
            categories={browse.categories}
            selected={selectedCategory}
            onSelect={setSelectedCategory}
            totalCount={products.length}
          />
        </View>}

        {/* ── Product Grid header (the grid itself is the list body) ── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            {/* "Trending" belongs to the event-ranked row above; this grid is
                the catalog itself, ordered by the sales the marketplace shows. */}
            <View style={styles.gridHeaderLeft}>
              <Text style={styles.sectionTitle}>
                {locale === "en" ? "Browse products" : "Eeg Alaabta"}
              </Text>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>
                  {loading ? "…" : catalogBySales.length}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={() => router.push({pathname: "/search", params: {tab: "catalog"}})}>
              <Text style={styles.seeAll}>{t("home.seeAll")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    ),
    [
      locale,
      user,
      notifCount,
      router,
      t,
      showTrendingSection,
      trendingHeading.title,
      trendingHeading.caption,
      trendingLoading,
      trendingItems,
      trendingStatus,
      trendingOnScreen,
      onTrendingLayout,
      browse.categories,
      selectedCategory,
      products.length,
      catalogBySales.length,
      loading,
    ]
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
    [router]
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
            width: "100%", maxWidth: 760, alignSelf: "center",
            paddingTop: insets.top + SPACING.md,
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
  container: {
    flex: 1,
    backgroundColor: COLORS.warmWhite,
  },
  // Header
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    marginBottom: 10,
  },
  destination: {
    flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44,
    flexShrink: 1, marginLeft: "auto", marginRight: 10, paddingLeft: 6,
  },
  city: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.black },
  notifButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  notifBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    paddingHorizontal: 4,
    height: 18,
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
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    minHeight: 52,
    paddingVertical: 8,
    marginHorizontal: SPACING.lg,
    marginBottom: 14,
  },
  searchPlaceholder: {
    flex: 1,
    marginLeft: SPACING.sm,
    fontSize: 14,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
  },
  searchAction: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  // Hero Banner
  heroWrap: {
    marginHorizontal: SPACING.lg,
    marginBottom: 0,
  },
  heroSlide: {
    minHeight: 180,
    backgroundColor: COLORS.darkSurface,
    justifyContent: "flex-end",
    borderRadius: 20,
    overflow: "hidden",
    position: "relative",
  },
  heroImg: { width: "100%", height: "100%", position: "absolute" },
  heroGradient: { ...StyleSheet.absoluteFill },
  heroOverlay: { padding: 20, paddingTop: 40, gap: 14, alignItems: "flex-start" },
  heroTitle: { fontSize: 31, fontFamily: FONTS.bold, color: COLORS.white, lineHeight: 34, letterSpacing: -1.2 },
  heroLink: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.primary,
    paddingHorizontal: 15, minHeight: 40, borderRadius: 22 },
  heroSub: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black, flexShrink: 1 },
  dotTarget: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  heroDots: { flexDirection: "row", justifyContent: "center" },
  heroDot: { width: 12, height: 4, borderRadius: 4, backgroundColor: COLORS.border },
  heroDotActive: { width: 28, backgroundColor: COLORS.primary },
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
    flexShrink: 1, fontSize: 19, letterSpacing: -0.55,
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
    color: COLORS.textSecondary,
    lineHeight: 16,
  },
  seeAll: {
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.gray700,
  },
  // Product grid rows (virtualised: two ProductCards per row)
  gridRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.lg,
  },
  gridOddSpacer: { width: "48%" },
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
