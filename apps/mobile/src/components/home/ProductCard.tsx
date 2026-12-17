import { illustrationFor } from "@/lib/somaliaPicks";
import { useAuthStore } from "@/store/auth";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
} from "react-native";
import { Image } from "expo-image";
import { Plus, Star, Flame, Images } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import type { Product } from "@/types";
import { useCartStore } from "@/store/cart";
import { describeMoq, resolveMoq } from "@/lib/moqIngest";
import { useFx, DEFAULT_CNY_PER_USD } from "@/lib/exchange";
import { useI18n } from "@/lib/i18n";
import { trackAddToCart, trackProductView, trackSearchClick } from "@/api/browseEvents";
import { prefersReduceMotion } from "@/lib/useReduceMotion";

interface ProductCardProps {
  product: Product;
  onPress?: () => void;
  /**
   * Which engagement the opening of THIS card reports. "view" is a browse
   * surface (home grid, wishlist); "search_click" is a search result. The
   * server throttles (product, event, 60 s), so the detail screen's own view
   * event never double-counts a card opened one moment earlier.
   */
  eventKind?: "view" | "search_click";
}

// Module-level so a memoized card doesn't allocate a new lookup object on
// every render of every visible card while the list scrolls.
const MARKETPLACE_BADGE_COLORS: Record<string, string> = {
  "1688": "#FF6600",
  taobao: "#FF5000",
  yiwugo: "#1A8CFF",
  chinasuuq: COLORS.primary,
};

export const ProductCard = React.memo(
  function ProductCard({ product, onPress, eventKind = "view" }: ProductCardProps) {
    const { locale } = useI18n();
    const addItem = useCartStore((s) => s.addItem);
    const { cnyPerUsd } = useFx();

    const photos = product.images ?? [];
    const thumb = photos[0] || null;
    const [failedUri, setFailedUri] = useState<string | null>(null);
    const thumbFailed = failedUri === thumb;
    const showPhoto = thumb !== null && !thumbFailed;
    const sample = showPhoto ? undefined : illustrationFor(product.title_english);

    // Title chain that finally includes Somali: in Somali mode the Somali
    // title wins, then English, then the original Chinese; in English mode
    // English wins but a Somali translation still beats nothing rather than
    // falling straight to a Chinese-only title.
    const displayTitle = useMemo(() => {
      const chain =
        locale === "so"
          ? [product.title_somali, product.title_english, product.title_original]
          : [product.title_english, product.title_somali, product.title_original];
      for (const candidate of chain) {
        if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
      }
      return "";
    }, [product, locale]);

    // `price_usd_estimated` is a snapshot taken when the row was cached — often at
    // the cold-start default, and it never moves when the admin changes the rate.
    // Deriving from the yuan figure at render keeps every card, the cart and the
    // checkout total agreeing with the one number in Admin → Settings.
    const priceCny = Number(product.price_cny_min) || 0;
    // Plausible CNY-per-USD band, same as the FX store: a flipped/stale rate must
    // never render ¥1 as $10,000.
    const rate = Math.min(Math.max(Number(cnyPerUsd) || DEFAULT_CNY_PER_USD, 2), 20);
    const usdPrice = priceCny > 0 ? priceCny / rate : Number(product.price_usd_estimated) || 0;

    // Smart MOQ parsing — only re-derived when the product itself changes, not
    // on every rate tick or list re-render.
    const minimum = useMemo(() => resolveMoq(product), [product]);
    const smartMOQ = Math.max(1, minimum.displayMoq);

    // Press feedback: a small scale/elevation dip (the old card only dimmed via
    // activeOpacity). Honours the device's reduce-motion setting; the flag is
    // read imperatively so a list of memoized cards never re-renders for it.
    const pressScale = useRef(new Animated.Value(1)).current;
    const beginPress = useCallback(() => {
      if (prefersReduceMotion()) return;
      Animated.spring(pressScale, {
        toValue: 0.97,
        friction: 6,
        tension: 200,
        useNativeDriver: true,
      }).start();
    }, [pressScale]);
    const endPress = useCallback(() => {
      if (prefersReduceMotion()) return;
      Animated.spring(pressScale, {
        toValue: 1,
        friction: 5,
        tension: 160,
        useNativeDriver: true,
      }).start();
    }, [pressScale]);

    const handleOpen = useCallback(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Real browsing feeds the trending ledger from here on — this card, not
      // only TrendingRow, reports its own opens.
      if (eventKind === "search_click") trackSearchClick(product);
      else trackProductView(product);
      onPress?.();
    }, [eventKind, onPress, product]);

    const signedIn = useAuthStore((state) => !!state.user?.id);
    const quickAdd = signedIn && !product.variants?.length && usdPrice > 0 && product.stock_status !== "out_of_stock";
    const addLabel = quickAdd
      ? (locale === "so" ? "Ku dar" : "Add to cart")
      : (locale === "so" ? "Eeg alaabta" : "View product");
    const handleAdd = useCallback(() => {
      if (!quickAdd) return handleOpen();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      addItem(product, smartMOQ);
      trackAddToCart(product);
    }, [addItem, product, smartMOQ, quickAdd, handleOpen]);

    const featured = product.curation?.featured === true;
    const lowStock = product.stock_status !== "in_stock";

    return (
    <Animated.View style={[styles.cardOuter, { transform: [{ scale: pressScale }] }]}>
      <TouchableOpacity
        style={styles.card}
        accessibilityRole="button"
        activeOpacity={0.9}
        onPress={handleOpen}
        onPressIn={beginPress}
        onPressOut={endPress}
      >
        <View style={styles.photoBox}>
          {showPhoto ? (
            <Image
              source={{ uri: thumb }}
              style={styles.image}
              contentFit="cover"
              transition={150}
              cachePolicy="memory-disk"
              recyclingKey={thumb ?? `placeholder-${product.id}`}
              placeholder={COLORS.gray100}
              onError={() => setFailedUri(thumb)}
            />
          ) : sample ? (
            <Image source={sample} style={styles.image} contentFit="cover" recyclingKey={product.id} />
          ) : (
            <View style={styles.imageFallback}>
              <Image source={require("../../../assets/icons/packaging.webp")} style={{width: 46, height: 46}} contentFit="contain" />
              <Text style={styles.imageFallbackText} numberOfLines={1}>
                {locale === "so" ? "Sawir ma jiro" : "No photo yet"}
              </Text>
            </View>
          )}

          {!!sample && !lowStock && (
            <View style={styles.stockBadge}>
              <Text style={styles.stockBadgeText}>{locale === "so" ? "Sawir tusaale ah" : "Illustration"}</Text>
            </View>
          )}
          {photos.length > 1 && (
            <View style={styles.imageCountPill}>
              <Images size={10} color={COLORS.white} />
              <Text style={styles.imageCountText}>{photos.length}</Text>
            </View>
          )}

          {/* Marketplace badge */}
          <View
            style={[
              styles.marketBadge,
              { backgroundColor: MARKETPLACE_BADGE_COLORS[product.marketplace] || COLORS.primary },
            ]}
          >
            <Text style={styles.marketBadgeText}>{product.marketplace}</Text>
          </View>

          {/* Stock, only when it is not the ordinary case. */}
          {lowStock && (
            <View style={styles.stockBadge}>
              <Text style={styles.stockBadgeText}>
                {product.stock_status === "out_of_stock"
                  ? locale === "so"
                    ? "Dhammaaday"
                    : "Sold out"
                  : locale === "so"
                    ? "Yar"
                    : "Low stock"}
              </Text>
            </View>
          )}

          {/* Featured ribbon — the staff pick the website's Mission Control
              pins via the reserved `_curation` attribute; rank 1 reads "#1 pick". */}
          {featured && (
            <View style={styles.ribbonWrap}>
              <Star size={9} color={COLORS.black} fill={COLORS.black} />
              <Text style={styles.ribbonText}>
                {product.curation?.rank
                  ? `${locale === "so" ? "Dooro" : "Pick"} #${product.curation.rank}`
                  : locale === "so"
                    ? "La Doortay"
                    : "Featured"}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.info}>
          {!!product.category && (
            <Text style={styles.categoryChip} numberOfLines={1}>{product.category}</Text>
          )}
          <Text style={styles.title} numberOfLines={2}>
            {displayTitle}
          </Text>

          <View style={styles.priceRow}>
            {/* No price is not a price: "$0.00" tells a customer the item is
                free. Say the price is on request instead. */}
            <Text style={styles.price}>
              {usdPrice > 0
                ? `$${usdPrice.toFixed(2)}`
                : locale === "so"
                  ? "Qiimo la weydiiyo"
                  : "Price on request"}
            </Text>
            <View
              style={[
                styles.stockDot,
                {
                  backgroundColor:
                    product.stock_status === "in_stock"
                      ? COLORS.success
                      : COLORS.warning,
                },
              ]}
            />
            {product.price_cny_max > product.price_cny_min && (
              <Text style={styles.cnyRange}>
                ¥{product.price_cny_min}~{product.price_cny_max}
              </Text>
            )}
          </View>

          {(product.sales_count > 0 || product.supplier_rating > 0) && (
            <View style={styles.statsRow}>
              {product.sales_count > 0 && (
                <View style={styles.statChip}>
                  <Flame size={10} color={COLORS.primary} />
                  <Text style={styles.stat}>
                    {product.sales_count > 999
                      ? `${Math.round(product.sales_count / 100) / 10}k`
                      : `${product.sales_count}+`}
                  </Text>
                </View>
              )}
              {product.supplier_rating > 0 && (
                <View style={styles.statChip}>
                  <Star size={10} color="#F5A623" fill="#F5A623" />
                  <Text style={styles.stat}>{product.supplier_rating.toFixed(1)}</Text>
                </View>
              )}
            </View>
          )}

          <View style={styles.metaRow}>
            <View style={styles.moqChip}>
              <Text accessibilityLabel={describeMoq(minimum, locale)} numberOfLines={1} style={styles.moqChipText}>
                {minimum.enforce ? (locale === "so" ? "Ugu yar " : "Min. ") + smartMOQ : (locale === "so" ? "Hubi tirada" : "Check minimum")}
              </Text>
            </View>
          </View>
        </View>

      </TouchableOpacity>
        <TouchableOpacity
          style={styles.addButton}
          activeOpacity={0.75}
          onPress={handleAdd}
          accessibilityRole="button"
          accessibilityLabel={`${addLabel} · ${displayTitle}`}
        >
          {quickAdd && <Plus size={16} color={COLORS.black} strokeWidth={2.5} />}
          <Text style={styles.addText}>{addLabel}</Text>
        </TouchableOpacity>
    </Animated.View>
  );
  },
  // Lists (home grid, search results) hand every card a fresh inline `onPress`
  // closure on each parent render, which defeats the default shallow compare.
  // The only values that closure captures and that ever change are `product`
  // and the constant `eventKind`, so comparing those two is sufficient — a
  // "stale" onPress from the previous render still navigates to the same id.
  // Prices stay live because useFx() subscribes inside the card and re-renders
  // it on rate changes regardless of this comparator.
  (prev, next) => prev.product === next.product && prev.eventKind === next.eventKind
);

const styles = StyleSheet.create({
  cardOuter: {
    width: "48%",
    marginBottom: SPACING.md,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.035,
    shadowRadius: 12,
    elevation: 1,
  },
  card: { flex: 1 },
  photoBox: {
    width: "100%",
    aspectRatio: 1,
    backgroundColor: COLORS.gray100,
    position: "relative",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  imageFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.softOrange,
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
  },
  imageFallbackText: {
    fontSize: 10,
    fontFamily: FONTS.regular,
    color: COLORS.gray600,
  },
  marketBadge: {
    position: "absolute",
    top: SPACING.sm,
    left: SPACING.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  marketBadgeText: {
    fontSize: 9,
    fontFamily: FONTS.semibold,
    color: COLORS.white,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  ribbonWrap: {
    position: "absolute",
    top: 10,
    right: 10,
    backgroundColor: COLORS.black,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  ribbonText: {
    fontSize: 9,
    fontFamily: FONTS.bold,
    color: COLORS.primary,
    letterSpacing: 0.3,
  },
  stockBadge: {
    position: "absolute",
    bottom: SPACING.sm,
    left: SPACING.sm,
    backgroundColor: "rgba(17,17,17,0.72)",
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  stockBadgeText: {
    fontSize: 9,
    fontFamily: FONTS.semibold,
    color: COLORS.white,
  },
  imageCountPill: {
    position: "absolute",
    bottom: SPACING.sm,
    right: SPACING.sm,
    backgroundColor: "rgba(17,17,17,0.65)",
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  imageCountText: {
    fontSize: 10,
    fontFamily: FONTS.semibold,
    color: COLORS.white,
  },
  info: {
    padding: SPACING.md,
    gap: 5,
  },
  title: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    lineHeight: 18,
    letterSpacing: -.35,
  },
  priceRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  price: {
    flexShrink: 1,
    fontSize: 17,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    letterSpacing: -0.3,
  },
  stockDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  cnyRange: {
    flexShrink: 1,
    fontSize: 10,
    color: COLORS.textMuted,
  },
  statsRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 1,
  },
  statChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: COLORS.gray50,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  stat: {
    fontSize: 10,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  moqChip: {
    maxWidth: "100%",
    alignSelf: "flex-start",
    backgroundColor: COLORS.softOrange,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,90,10,0.25)",
  },
  moqChipText: {
    fontSize: 10,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
  },
  categoryChip: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.gray600,
  },
  addButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4,
    paddingHorizontal: 6, paddingVertical: 8, marginHorizontal: SPACING.sm,
    marginBottom: SPACING.sm, minHeight: 44, borderRadius: RADIUS.md,
    backgroundColor: COLORS.softOrange,
  },
  addText: { flexShrink: 1, fontFamily: FONTS.semibold, fontSize: 12, color: COLORS.black, textAlign: "center" },
});
