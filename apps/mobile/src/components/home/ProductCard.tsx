import { GlassFace } from "@/components/ui/Glass";
import React, { useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
} from "react-native";
import { Image } from "expo-image";
import { Plus, Package, Star, Flame, Images, Store } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { marketplaceLabel, isMarket } from "@/lib/marketApi";
import type { Product } from "@/types";
import { useCartStore } from "@/store/cart";
import { resolveMoq, describeMoq } from "@/lib/moqIngest";
import { useAuthStore } from "@/store/auth";
import { useListingImage } from "@/components/product/ListingImage";
import { useFx, DEFAULT_CNY_PER_USD } from "@/lib/exchange";
import { useI18n } from "@/lib/i18n";
import { trackAddToCart, trackProductView, trackSearchClick } from "@/api/browseEvents";
import { prefersReduceMotion } from "@/lib/useReduceMotion";
import PickGallery from "./PickGallery";
import { MarketLogo } from "./SearchMarkets";
import { productPhotos } from "./popularSelection";

interface ProductCardProps {
  columns?: 2 | 3 | 4;
  pick?: {
    saved: boolean;
    saving: boolean;
    toggle: (id: string) => void;
  };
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

// Share the photo geometry with the sibling add target, even on rotation.
const PHOTO_RATIO = 1.12;

export const ProductCard = React.memo(
  function ProductCard({ product, onPress, eventKind = "view", pick, columns = 2 }: ProductCardProps) {
    const { locale } = useI18n();
    const addItem = useCartStore((s) => s.addItem);
    const { cnyPerUsd } = useFx();

    const marketName = marketplaceLabel(product.marketplace);
    // A static second-photo preview avoids mounting a carousel per listing.
    const isPick = !!pick;
    const photos = useMemo(() => isPick ? productPhotos(product) : product.images ?? [], [product, isPick]);
    const { uri: thumb, sample, onError } = useListingImage(product);
    const second = photos.find(photo => photo !== thumb);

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
    const signedIn = useAuthStore(s => !!s.user);
    const quickAdd = signedIn && !product.variants?.length && usdPrice > 0 && product.stock_status !== "out_of_stock";
    const addLabel = quickAdd ? (locale === "so" ? "Ku dar" : "Add to cart")
      : (locale === "so" ? "Eeg alaabta" : "View product");

    // Read the device setting at press time instead of subscribing every card.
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
      if (prefersReduceMotion()) {
        pressScale.setValue(1);
        return;
      }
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

    const addScale = useRef(new Animated.Value(1)).current;
    const handleAdd = useCallback(() => {
      if (!quickAdd) return handleOpen();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      addItem(product, smartMOQ);
      trackAddToCart(product);
      if (!prefersReduceMotion()) {
        addScale.setValue(0.84);
        Animated.spring(addScale, {
          toValue: 1,
          friction: 5,
          tension: 215,
          useNativeDriver: true,
        }).start();
      }
    }, [addItem, addScale, product, smartMOQ, quickAdd, handleOpen]);

    const featured = product.curation?.featured === true;
    const lowStock = product.stock_status !== "in_stock";

    return (
      <Animated.View style={[styles.cardOuter, { width: columns === 4 ? "23.5%" : columns === 3 ? "32%" : "48.5%", transform: [{ scale: pressScale }] }]}>
        {pick && (
          <View style={[styles.photoBox, styles.pickPhoto]}>
            <PickGallery
              key={product.id}
              images={photos}
              aspectRatio={PHOTO_RATIO}
              title={displayTitle}
              saved={pick.saved}
              saving={pick.saving}
              onSave={() => pick.toggle(product.id)}
              onOpen={handleOpen}
            />
          </View>
        )}
        <TouchableOpacity
          style={[styles.card, pick && styles.pickInfo]}
          accessibilityRole="button"
          activeOpacity={0.92}
          onPress={handleOpen}
          onPressIn={beginPress}
          onPressOut={endPress}
        >
          {!pick && (
            <View style={styles.photoBox}>
              {thumb ? (
                <Image
                  source={{ uri: thumb }}
                  style={styles.image}
                  contentFit="cover"
                  transition={prefersReduceMotion() ? 0 : 150}
                  cachePolicy="memory-disk"
                  recyclingKey={thumb ?? `placeholder-${product.id}`}
                  onError={onError}
                />
              ) : sample ? (
                <Image source={sample} style={styles.image} contentFit="cover" recyclingKey={product.id}
                  accessibilityLabel={locale === "so" ? "Sawir tusaale ah" : "Illustration"} />
              ) : (
                <View style={styles.imageFallback}>
                  <Package size={26} color={COLORS.primaryDark} strokeWidth={1.6} />
                  <Text style={styles.imageFallbackText} numberOfLines={1}>
                    {locale === "so" ? "Sawir ma jiro" : "No photo yet"}
                  </Text>
                </View>
              )}

              {photos.length > 1 && (
                <View style={styles.imageCountPill}>
                  {second && thumb ? (
                    <Image
                      source={{ uri: second }}
                      style={styles.peekImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      recyclingKey={second}
                    />
                  ) : (
                    <Images size={13} color={COLORS.textSecondary} />
                  )}
                  <Text style={styles.imageCountText}>{photos.length}</Text>
                </View>
              )}

              {(featured || !!sample) && (
                <View style={styles.ribbons}>
                  {!!sample && (
                    <View style={[styles.ribbonWrap, styles.sampleRibbon]}>
                      <Text style={styles.sampleLabel}>{locale === "so" ? "Tusaale" : "Illustration"}</Text>
                    </View>
                  )}
                  {featured && (
                    <View style={styles.ribbonWrap}>
                      <Star size={11} color={COLORS.primaryDark} fill={COLORS.primary} />
                      <Text style={styles.ribbonText} numberOfLines={1}>
                        {product.curation?.rank
                          ? `${locale === "so" ? "Dooro" : "Pick"} #${product.curation.rank}`
                          : locale === "so"
                            ? "La Doortay"
                            : "Featured"}
                      </Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          <View style={styles.info}>
            <View style={styles.marketRow}>
              {isMarket(product.marketplace) ? (
                <MarketLogo market={product.marketplace} size={15} />
              ) : (
                <Store size={15} color={COLORS.primaryDark} />
              )}
              <Text style={styles.marketName} numberOfLines={1}>{marketName}</Text>
              {pick && featured && (
                <Star size={12} color={COLORS.primaryDark} fill={COLORS.primary} />
              )}
            </View>
            <Text style={styles.title} numberOfLines={2}>
              {displayTitle}
            </Text>

            <View style={styles.priceRow}>
              <Text style={styles.price}>
                {usdPrice > 0 ? "$" + usdPrice.toFixed(2) : locale === "so" ? "Weydii qiimaha" : "Get a quote"}
              </Text>
              <Text style={styles.moq}>{describeMoq(minimum, locale)}</Text>
            </View>
            {product.price_cny_max > product.price_cny_min && (
              <Text style={styles.stat}>¥{product.price_cny_min}~{product.price_cny_max}</Text>
            )}
            {lowStock && (
              <View style={styles.stockRow}>
                <View style={[styles.stockDot, styles.stockWarning]} />
                <Text style={styles.stockText}>
                  {product.stock_status === "out_of_stock"
                    ? locale === "so" ? "Dhammaaday" : "Sold out"
                    : locale === "so" ? "Yar" : "Low stock"}
                </Text>
              </View>
            )}

            <View style={styles.statsRow}>
              {!lowStock && <View style={styles.stockDot} />}
              {Boolean(product.category) && (
                <Text style={styles.category} numberOfLines={1}>{product.category}</Text>
              )}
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
          </View>
        </TouchableOpacity>
        <View pointerEvents="none" style={styles.outline} />

        {/* Sibling touch targets let screen readers open a listing or add it independently. */}
        <View pointerEvents="box-none" style={styles.addOverlay}>
          <Animated.View style={{ transform: [{ scale: addScale }] }}>
            <TouchableOpacity
              style={styles.addButton}
              activeOpacity={0.75}
              onPress={handleAdd}
              accessibilityRole="button"
              accessibilityLabel={[addLabel, displayTitle].join(", ")}
            >
              <View style={styles.addCircle}>
                <GlassFace tone="primary" radius={17} />
                <Plus size={20} color={COLORS.black} strokeWidth={2.6} />
              </View>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Animated.View>
    );
  },
  // List rows recreate navigation closures for the same product ID.
  (prev, next) => prev.product === next.product && prev.columns === next.columns && prev.eventKind === next.eventKind
    && prev.pick?.saved === next.pick?.saved && prev.pick?.saving === next.pick?.saving
    && prev.pick?.toggle === next.pick?.toggle
);

const styles = StyleSheet.create({
  cardOuter: {
    marginBottom: SPACING.md,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    shadowColor: "#603410",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  card: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    overflow: "hidden",
  },
  outline: {
    position: "absolute",
    top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  photoBox: {
    width: "100%",
    aspectRatio: PHOTO_RATIO,
    backgroundColor: COLORS.gray100,
    overflow: "hidden",
  },
  pickPhoto: { borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  pickInfo: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  image: { width: "100%", height: "100%" },
  imageFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primaryBg,
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
  },
  imageFallbackText: {
    textAlign: "center",
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
  },
  ribbons: {
    position: "absolute",
    top: SPACING.sm,
    left: SPACING.sm,
    maxWidth: "90%",
    alignItems: "flex-start",
    gap: 3,
  },
  sampleRibbon: { backgroundColor: "rgba(255,255,255,0.94)" },
  sampleLabel: { color: COLORS.textSecondary, fontFamily: FONTS.medium, fontSize: 10 },
  ribbonWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 7,
    paddingVertical: 4,
    backgroundColor: COLORS.softOrange,
  },
  ribbonText: {
    flexShrink: 1,
    fontSize: 10,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
  },
  imageCountPill: {
    position: "absolute",
    bottom: SPACING.sm,
    left: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: RADIUS.sm,
    padding: 2,
    paddingRight: 7,
    backgroundColor: "rgba(255,255,255,0.94)",
  },
  peekImage: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: COLORS.gray100,
  },
  imageCountText: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  info: { padding: 10, gap: 5 },
  marketRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  marketIcon: { width: 15, height: 15, borderRadius: 4 },
  marketName: {
    flexShrink: 1,
    fontSize: 11,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
  },
  title: {
    fontSize: 14,
    lineHeight: 18,
    minHeight: 36,
    letterSpacing: -0.25,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  priceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: 6,
    rowGap: 2,
  },
  price: {
    fontSize: 18,
    letterSpacing: -0.65,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  moq: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
  },
  stockRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  stockDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.success,
  },
  stockWarning: { backgroundColor: COLORS.warning },
  stockText: {
    flexShrink: 1,
    fontSize: 11,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
  },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 5,
  },
  category: {
    flexShrink: 1,
    fontSize: 11,
    color: COLORS.textMuted,
    fontFamily: FONTS.regular,
  },
  statChip: { flexDirection: "row", alignItems: "center", gap: 2 },
  stat: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textMuted,
  },
  addOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    aspectRatio: PHOTO_RATIO,
    alignItems: "flex-end",
    justifyContent: "flex-end",
    padding: 3,
  },
  addButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#B44007",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.21,
    shadowRadius: 5,
    elevation: 3,
  },
});
