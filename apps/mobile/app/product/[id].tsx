import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { PickDetail } from "@/components/product/PickDetail";
import { pickIndex } from "@/components/home/SavedPicks";
import { listingMedia } from "@/lib/somaliaPicks";
import { SITE_URL, WHATSAPP_LINK } from "@/lib/constants";
import { quoteUrl } from "@/lib/pickCatalog";
import { BackButton } from "@/components/ui/BackButton";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Linking,
  Platform,
  Alert,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { marketplaceLabel } from "@/lib/marketApi";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Star,
  Truck,
  MessageCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Heart,
  Flame,
  Package,
  RefreshCw,
  SearchX,
  WifiOff,
} from "lucide-react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { formatUSD, formatCNY } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { useFx } from "@/lib/exchange";
import { useAuthStore } from "@/store/auth";
import { useCartStore } from "@/store/cart";
import { getProductById, toggleFavorite, isFavorite as isFavoriteOnServer } from "@/db";
import type { Product } from "@/types";
import { moqOrderRules, describeMoq } from "@/lib/moqIngest";
import type { ResolvedMoq } from "@/lib/moqIngest";
import { getSuggestedQuantities } from "@/lib/moq";
import { recordProductEvent } from "@/api/productEvents";
import AiTranslateCard from "@/components/product/AiTranslateCard";
import ImageCarousel from "@/components/product/ImageCarousel";
import VariantSelector from "@/components/product/VariantSelector";
import QuantitySelector from "@/components/product/QuantitySelector";
import PriceTable from "@/components/product/PriceTable";
import ProductSkeleton from "@/components/product/ProductSkeleton";
import ScreenReveal from "@/components/product/ScreenReveal";
import { useProductVariants } from "@/components/product/useProductVariants";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";

/**
 * The MOQ evidence a stored product carries: the marketplace wording its MOQ was
 * read out of, plus the supplier's own spec fields and description. Handed to
 * moqOrderRules() — the only MOQ reader in the app, so no screen parses 起批
 * itself. The title stays out: "5件套" in a product name is a set count.
 */
function moqEvidence(p: Product): string {
  const lines: string[] = [];
  if (p.moq_raw_text) lines.push(p.moq_raw_text);
  for (const [k, v] of Object.entries(p.attributes || {})) {
    if (k.startsWith("_")) continue; // staff metadata, never a customer spec
    if (v) lines.push(`${k}: ${v}`);
  }
  if (p.description_original) lines.push(p.description_original);
  if (p.description_english) lines.push(p.description_english);
  return lines.join("\n").slice(0, 4000);
}

/** Who stood behind the MOQ number, in the customer's language. */
function moqSourceLine(r: ResolvedMoq, locale: "en" | "so"): string {
  const pct = r.confidence > 0 ? ` (${Math.round(r.confidence * 100)}%)` : "";
  if (r.source === "manual")
    return locale === "so" ? "Dalabka ugu yar waxaa xaqiijiyay shaqaalahayaga" : "Confirmed by ChinaSuuq staff";
  if (r.source === "ai")
    return locale === "so" ? "Bogg alaabta ayaa ka soo qaatay" + pct : "Extracted from the listing" + pct;
  if (r.source === "regex")
    return locale === "so" ? "Waxaa laga helay bogga alaabta" + pct : "Detected from the listing" + pct;
  return locale === "so" ? "Dalabka ugu yar laguma sheegin bogga" : "Not stated on the listing";
}

/**
 * Attributes are rendered to customers as product specs. The website team now
 * stores internal staff metadata in the same object under `_`-prefixed keys
 * (e.g. `_curation`), so every render site filters them out. A tiny local helper
 * rather than a db change, because the shared layer is owned elsewhere.
 */
function customerAttributes(attrs: Record<string, string> | undefined): Array<[string, string]> {
  return Object.entries(attrs ?? {}).filter(([k]) => !k.startsWith("_"));
}

/**
 * Somali is a first-class language here, not an afterthought. When the app is in
 * Somali, show the Somali title/description first; otherwise English first. The
 * scraped original is the last resort so a curated row is never blank.
 */
function displayTitle(p: Product, locale: "en" | "so"): string {
  if (locale === "so") return p.title_somali || p.title_english || p.title_original;
  return p.title_english || p.title_somali || p.title_original;
}
function displayDescription(p: Product, locale: "en" | "so"): string {
  if (locale === "so") return p.description_somali || p.description_english || p.description_original || "";
  return p.description_english || p.description_somali || p.description_original || "";
}

/**
 * The product screen is where a customer lands from a shared link with a row
 * that may be half-populated (no images, no title, a MOQ the importer never
 * read), and it had no boundary: the throw escaped to the root fallback and
 * took the tab bar with it. Wrapping the component rather than one return also
 * covers the not-found, loading and error renders.
 */
export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pick = pickIndex.byId.get(id);
  return (
    <RouteErrorBoundary>
      {pick ? <PickDetail key={id} item={pick} /> : <ProductDetailScreenContent key={id} />}
    </RouteErrorBoundary>
  );
}

function ProductDetailScreenContent() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const addItem = useCartStore((s) => s.addItem);
  const user = useAuthStore((s) => s.user);
  const fx = useFx();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [togglingFav, setTogglingFav] = useState(false);

  const [qty, setQty] = useState(1);
  const [variantSelections, setVariantSelections] = useState<Record<string, string>>({});
  const [descExpanded, setDescExpanded] = useState(false);

  const [reloadToken, setReloadToken] = useState(0);

  // Load real product from the resilient data layer. A null result is "not
  // found"; only an unexpected throw is an error — the two states read
  // differently so a network failure never masquerades as an empty catalog.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(false);
    getProductById(id ?? "")
      .then((p) => {
        if (!active) return;
        if (p) setProduct(p);
        else setNotFound(true);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, reloadToken]);

  const retry = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setReloadToken((n) => n + 1);
  }, []);

  /** MOQ floor, price ladder, carton size — resolved once, from stored provenance. */
  const order = useMemo(
    () => (product ? moqOrderRules(product, moqEvidence(product)) : null),
    [product]
  );
  const rules = order?.rules ?? null;
  const resolution = order?.resolution ?? null;
  const structure = order?.structure ?? null;

  /** Quick-buy amounts: the floor, carton multiples, every tier boundary. */
  const suggestedQtys = useMemo<number[]>(
    () => (rules ? getSuggestedQuantities(rules) : [1, 2, 5, 10]),
    [rules]
  );

  // The stepper ceiling has to clear a 5000-piece carton minimum.
  const qtyMax = useMemo(
    () => Math.max(999, resolution?.displayMoq ?? 1, ...suggestedQtys),
    [resolution?.displayMoq, suggestedQtys]
  );

  // Open on a quantity the supplier will actually sell, not on 1.
  useEffect(() => {
    if (!resolution) return;
    setQty((q) => (q < resolution.displayMoq ? resolution.displayMoq : q));
  }, [resolution?.displayMoq]);

  // Variant dimensions: inline catalog variants (if any) plus a screen-local
  // read of source_product_variants for real colour/size swatches.
  const variantGroups = useProductVariants(product?.id, product?.variants);

  // Auto-select the first option of every dimension once, so the cart line and
  // WhatsApp message are never left with an empty choice.
  useEffect(() => {
    if (variantGroups.length === 0) return;
    setVariantSelections((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const g of variantGroups) {
        if (!next[g.name] && g.options.length > 0) {
          next[g.name] = g.options[0].label;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [variantGroups]);

  // Check if this product is in the user's wishlist.
  const favoriteVersion = useRef(0);
  useEffect(() => {
    const version = ++favoriteVersion.current;
    setIsFavorite(false);
    if (!user?.id || !id) return;
    void isFavoriteOnServer(user.id, id)
      .then(saved => { if (version === favoriteVersion.current) setIsFavorite(saved); })
      .catch(e => console.warn("[product] favorite state read failed", e));
    return () => { favoriteVersion.current++; };
  }, [id, user?.id]);

  // Engagement telemetry: one `view` when the product really opened. The server
  // throttles a repeat inside 60s, and recordProductEvent catches its own
  // failures, so this is fire-and-forget and never blocks or awaits the UI.
  useEffect(() => {
    if (!product) return;
    void recordProductEvent({
      productId: product.id,
      eventType: "view",
      marketplaceKey: product.marketplace,
    });
  }, [product?.id, product]);

  const handleToggleFavorite = async () => {
    if (!product || togglingFav) return;
    if (!user?.id) {
      router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
      return;
    }
    if (!id) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const version = ++favoriteVersion.current;
    setTogglingFav(true);
    try {
      const res = await toggleFavorite(user.id, id);
      if (version !== favoriteVersion.current) return;
      if (!res.ok) {
        // The heart must not move on a write the server refused.
        Alert.alert(
          locale === "so" ? "Ma kaydsan karin" : "Could not save",
          locale === "so"
            ? "Hubi xiriirkaaga oo isku day mar kale."
            : "Check your connection and try again."
        );
        return;
      }
      setIsFavorite(res.saved);
    } catch (e) {
      // The heart must not silently stay unchanged on a failed write.
      console.warn("[product] favourite toggle failed", e);
      Alert.alert(
        locale === "so" ? "Ma kaydsan karin" : "Could not save",
        locale === "so"
          ? "Hubi xiriirkaaga oo isku day mar kale."
          : "Check your connection and try again."
      );
    } finally {
      setTogglingFav(false);
    }
  };

  const { photos: images, pick: reference } = useMemo(() => listingMedia(product ?? {}), [product]);

  // The yuan figure is the fact; derive USD from CNY at the live rate and keep
  // the stored snapshot only for CNY-less rows — matching ProductCard and the
  // cart so every surface agrees with the admin's one rate.
  const rate = Math.min(Math.max(Number(fx.cnyPerUsd) || 7, 2), 20);
  const usdPrice = useMemo(() => {
    if (!product) return 0;
    const cny = Number(product.price_cny_min) || 0;
    return cny > 0 ? cny / rate : Number(product.price_usd_estimated) || 0;
  }, [product, rate]);

  const attributes = useMemo(() => customerAttributes(product?.attributes), [product]);

  const addProduct = (buyNow: boolean) => {
    if (!user?.id) {
      router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
      return;
    }
    if (!product || !(usdPrice > 0) || product.stock_status === "out_of_stock") return;
    Haptics.impactAsync(buyNow ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium);
    addItem(product, qty, variantSelections);
    void recordProductEvent({
      productId: product.id,
      eventType: "add_to_cart",
      marketplaceKey: product.marketplace,
    });
    if (buyNow || Platform.OS === "web") {
      router.push("/cart");
      return;
    }
    const title = displayTitle(product, locale);
    Alert.alert(
      locale === "so" ? "Waa lagu daray" : "Added to Cart",
      `${title} (×${qty})`,
      [
        { text: locale === "so" ? "Sii wad" : "Continue Shopping", style: "cancel" },
        { text: locale === "so" ? "Eeg Karada" : "View Cart", onPress: () => router.push("/cart") },
      ]
    );
  };

  const handleWhatsAppOrder = async () => {
    if (!product) return;
    try {
      const qs = Object.entries(variantSelections)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");
      const msg = `${displayTitle(product, locale)}\n\n${usdPrice > 0 ? "Est. price: " + formatUSD(usdPrice) : "Please confirm price"} ${
        product.price_cny_min > 0 ? formatCNY(product.price_cny_min) : ""
      }\nQuantity: ${qty}\n${qs ? `Options: ${qs}\n` : ""}${
        resolution ? describeMoq(resolution, locale) : `MOQ: ${product.moq}`
      }${resolution?.raw ? ` (${resolution.raw})` : ""}`;
      const url = WHATSAPP_LINK + "?text=" + encodeURIComponent("ChinaSuuq · " + msg);
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
      } else {
        Alert.alert(
          locale === "so" ? "WhatsApp ma jiro" : "WhatsApp not available",
          locale === "so" ? "Soo rakib WhatsApp." : "Please install WhatsApp to use this feature."
        );
      }
    } catch {
      Alert.alert("Error", "Unable to open WhatsApp.");
    }
  };

  // Header is shared across every state so the back button always works.
  const header = (
    <View style={styles.header}>
      <BackButton fallback="/(tabs)/home" />
      <Text style={styles.headerTitle} numberOfLines={1}>
        {locale === "so" ? "Faahfaahinta alaabta" : "Product details"}
      </Text>
      <GlassPressable
        style={styles.headerBtn}
        onPress={handleToggleFavorite}
        disabled={togglingFav || loading || !product}
        accessibilityRole="button"
        accessibilityState={{ selected: isFavorite }}
        accessibilityLabel={isFavorite ? locale === "so" ? "Ka saar" : "Remove from wishlist" : locale === "so" ? "Kaydi" : "Save to wishlist"}
      >
        <Heart
          size={22}
          color={isFavorite ? COLORS.error : COLORS.black}
          fill={isFavorite ? COLORS.error : "transparent"}
        />
      </GlassPressable>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <ProductSkeleton />
      </SafeAreaView>
    );
  }

  // Genuine failure: read as failure, with a way to try again.
  if (error && !product) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <ScrollView contentContainerStyle={styles.stateWrap}>
          <View style={styles.stateIcon}>
            <WifiOff size={30} color={COLORS.warning} />
          </View>
          <Text style={styles.stateTitle}>
            {locale === "so" ? "Alaabta lama soo dejin karin" : "Couldn't load this product"}
          </Text>
          <Text style={styles.stateSubtitle}>
            {locale === "so"
              ? "Xiriirka internetka ayaa u muuqda mid go'an. Isku day mar kale."
              : "The connection dropped before the item arrived. Try again."}
          </Text>
          <GlassPressable tone="primary" style={styles.statePrimaryBtn} onPress={retry}>
            <RefreshCw size={16} color={COLORS.black} />
            <Text style={styles.statePrimaryText}>{locale === "so" ? "Isku day mar kale" : "Try again"}</Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Distinct "not found": the row genuinely isn't there — empty, not broken.
  if (notFound || !product) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <ScrollView contentContainerStyle={styles.stateWrap}>
          <View style={styles.stateIcon}>
            <SearchX size={30} color={COLORS.gray400} />
          </View>
          <Text style={styles.stateTitle}>
            {locale === "so" ? "Alaabta lama helin" : "Product not found"}
          </Text>
          <Text style={styles.stateSubtitle}>
            {locale === "so"
              ? "Alaabtan waa laga yaabaa in la saaray ama aanan diyaar ahayn."
              : "This item may have been removed or isn't available yet."}
          </Text>
          <GlassPressable style={styles.stateSecondaryBtn} onPress={retry}>
            <RefreshCw size={15} color={COLORS.primary} />
            <Text style={styles.stateSecondaryText}>{locale === "so" ? "Dib u eeg" : "Check again"}</Text>
          </GlassPressable>
          <GlassPressable tone="peach"
            style={styles.stateLink}
            onPress={() => router.push("/search")}
          >
            <Text style={styles.stateLinkText}>
              {locale === "so" ? "Raadi alaab kale" : "Browse other products"}
            </Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const sample = reference?.image;
  const orderable = usdPrice > 0 && product.stock_status !== "out_of_stock";
  const requestQuote = () => {
    const options = Object.entries(variantSelections).map(([key, value]) => key + ": " + value);
    const request = [displayTitle(product, locale), ...options, "ChinaSuuq · " + product.id].join("\n");
    void Linking.openURL(quoteUrl(SITE_URL, request, qty)).catch(() =>
      Alert.alert(locale === "so" ? "Bogga lama furi karo" : "Couldn’t open quote form",
        locale === "so" ? "Isku day mar kale ama adeegso WhatsApp." : "Please try again or use WhatsApp."));
  };
  const stockInfo =
    product.stock_status === "in_stock"
      ? { color: COLORS.success, label: locale === "so" ? "Diyaar" : "In stock" }
      : product.stock_status === "out_of_stock"
        ? { color: COLORS.warning, label: locale === "so" ? "Dhammaaday" : "Out of stock" }
        : { color: COLORS.warning, label: locale === "so" ? "Yar" : "Low stock" };

  const salesLabel = product.sales_count
    ? locale === "so"
      ? `${product.sales_count.toLocaleString()} ka iibmay ${product.marketplace}`
      : `${product.sales_count.toLocaleString()} sold on ${product.marketplace}`
    : null;

  const cnyRange =
    product.price_cny_max > product.price_cny_min
      ? `${formatCNY(product.price_cny_min)} – ${formatCNY(product.price_cny_max)}`
      : formatCNY(product.price_cny_min);

  const description = displayDescription(product, locale);

  return (
    <SafeAreaView style={styles.container}>
      <LinearGradient colors={["#FFF0DE", "#FFFBF6", "#FFFFFF"]} locations={[0, .44, 1]} style={StyleSheet.absoluteFill} />
      {header}

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <ScreenReveal>
          {images.length > 0 || product.video ? (
            <ImageCarousel key={product.id} images={images} videoUrl={product.video ?? null} illustration={sample} />
          ) : sample ? (
            <View style={styles.placeholderWrap}>
              <Image source={sample} style={styles.sample} contentFit="contain" />
              <Text style={styles.shippingEstimate}>{locale === "so" ? "Sawir tusaale ah" : "Illustrative image"}</Text>
            </View>
          ) : (
            <View style={styles.placeholderWrap}>
              <Image source={require("../../assets/icons/packaging.webp")} style={styles.placeholderImage} contentFit="contain" />
              <Text style={styles.shippingEstimate}>{locale === "so" ? "Sawir ma jiro" : "Photo unavailable"}</Text>
            </View>
          )}
        </ScreenReveal>

        {/* Price card */}
        <ScreenReveal delay={60}>
          <View style={styles.infoCard}>
            {/* Provenance row — which marketplace this price came from, before
                the name, because it explains where every number below comes from. */}
            <View style={styles.provenanceRow}>
              <View style={styles.platformBadge}>
                <ShieldCheck size={12} color={COLORS.primaryDark} />
                <Text style={styles.platformText}>
                  {t("product.platform")} · {marketplaceLabel(product.marketplace)}
                </Text>
              </View>
              {Boolean(product.category) && (
                <View style={styles.categoryPill}>
                  <Text style={styles.categoryPillText} numberOfLines={1}>
                    {product.category}
                  </Text>
                </View>
              )}
            </View>

            <Text accessibilityRole="header" style={styles.productName} numberOfLines={3}>
              {displayTitle(product, locale)}
            </Text>

            <View style={styles.priceRow}>
              <View style={styles.priceBlock}>
                {usdPrice > 0 ? <View style={styles.usdLine}>
                  <Text style={styles.price}>{formatUSD(usdPrice)}</Text>
                  <Text style={styles.estTag}>{locale === "so" ? "qiyaas" : "est."}</Text>
                </View> : <Text style={styles.requestPrice}>{locale === "so" ? "Weydii qiimaha" : "Price on request"}</Text>}
                {product.price_cny_min > 0 && <Text style={styles.priceCNY}>
                  {cnyRange} · {locale === "so" ? "qiimaha warshadda" : "supplier price"}
                </Text>}
              </View>
              <View style={[styles.stockWrap, { backgroundColor: product.stock_status === "in_stock" ? COLORS.successBg : COLORS.warningBg }]}>
                <View style={[styles.stockDot, { backgroundColor: stockInfo.color }]} />
                <Text style={[styles.stockText, { color: product.stock_status === "in_stock" ? "#096342" : "#854507" }]}>
                  {stockInfo.label}
                </Text>
              </View>
            </View>

            {/* Stat strip: rating, marketplace sales, MOQ. Each is labelled by
                what it actually measures — "sold" is the SOURCE marketplace. */}
            {(product.supplier_rating > 0 || product.sales_count > 0 || resolution?.enforce) && (
            <View style={styles.statStrip}>
              <View style={styles.statCell}>
                <View style={styles.statValueRow}>
                  <Star size={13} color="#F5A623" fill="#F5A623" />
                  <Text style={styles.statValue}>
                    {product.supplier_rating ? product.supplier_rating.toFixed(1) : "—"}
                  </Text>
                </View>
                <Text style={styles.statLabel}>{locale === "so" ? "Qiimeyn" : "Rating"}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statCell}>
                <View style={styles.statValueRow}>
                  <Flame size={13} color={COLORS.primary} />
                  <Text style={styles.statValue}>
                    {product.sales_count
                      ? product.sales_count > 999
                        ? `${Math.round(product.sales_count / 100) / 10}k`
                        : String(product.sales_count)
                      : "—"}
                  </Text>
                </View>
                <Text style={styles.statLabel} numberOfLines={1}>
                  {locale === "so" ? "Iib" : "Sold"}
                </Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statCell}>
                <View style={styles.statValueRow}>
                  <Package size={13} color={COLORS.info} />
                  <Text style={styles.statValue}>
                    {resolution?.enforce ? resolution.displayMoq : "—"}
                  </Text>
                </View>
                <Text style={styles.statLabel}>{locale === "so" ? "Ugu yar" : "Min order"}</Text>
              </View>
            </View>

            )}
            {/* Sales provenance, in words, because the strip above cannot say it. */}
            {salesLabel && <Text style={styles.provenanceNote}>{salesLabel}</Text>}

            <View style={styles.shippingCard}>
              <View style={styles.shippingRow}>
                <Truck size={18} color={COLORS.primary} />
                <View style={styles.shippingBody}>
                  <Text style={styles.shippingLabel}>{t("product.shipping")}</Text>
                  <Text style={styles.shippingEstimate}>
                    {locale === "so" ? "Dooro rarka cirka ama badda marka aad dalbanayso." : "Choose air or sea freight at checkout."}
                  </Text>
                </View>
              </View>
              <View style={styles.shippingProtectRow}>
                <ShieldCheck size={18} color={COLORS.primary} />
                <Text style={styles.shippingProtect}>
                  {locale === "so" ? "Bixi rarka marka uu yimaado" : "Pay freight on arrival"}
                </Text>
              </View>
            </View>
          </View>
        </ScreenReveal>

        {/* Variants — real image swatches when the marketplace carries them. */}
        {variantGroups.length > 0 && (
          <ScreenReveal delay={100}>
            <VariantSelector
              groups={variantGroups}
              selections={variantSelections}
              heading={t("product.variants")}
              onSelect={(groupName, optionLabel) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setVariantSelections((prev) => ({ ...prev, [groupName]: optionLabel }));
              }}
            />
          </ScreenReveal>
        )}

        {/* Quantity + MOQ + one honest price table */}
        <ScreenReveal delay={140}>
          <View style={styles.sectionCard}>
            <View style={styles.qtyHeader}>
              <Text style={styles.sectionTitle}>{t("product.quantity")}</Text>
              {resolution && <Text style={styles.moqBadge}>{describeMoq(resolution, locale)}</Text>}
            </View>

            {resolution && (
              <Text style={styles.moqNote}>
                {moqSourceLine(resolution, locale)}
                {resolution.raw ? ` — “${resolution.raw}”` : ""}
              </Text>
            )}

            <PriceTable
              tiers={rules?.tiers ?? []}
              fallbackUnitCny={product.price_cny_min}
              qty={qty}
              cnyPerUsd={fx.cnyPerUsd}
              locale={locale}
            />

            <Text style={styles.qtyQuickLabel}>{locale === "so" ? "Xulasho degdeg ah" : "Quick quantities"}</Text>
            <View style={styles.qtyQuickRow}>
              {suggestedQtys.map((q) => (
                <GlassPressable
                  key={q}
                  tone={qty === q ? "peach" : "clear"}
                  accessibilityState={{ selected: qty === q }}
                  accessibilityLabel={locale === "so" ? `Tirada ${q}` : `Quantity ${q}`}
                  style={[styles.qtyQuickBtn, qty === q && styles.qtyQuickBtnActive]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setQty(q);
                  }}
                >
                  <Text style={[styles.qtyQuickText, qty === q && styles.qtyQuickTextActive]}>{q}</Text>
                </GlassPressable>
              ))}
            </View>

            {structure?.packSize ? (
              <Text style={styles.packNote}>
                {locale === "so" ? `Sanduq kasta ${structure.packSize} xabbadood` : `Sold in cartons of ${structure.packSize} pieces`}
              </Text>
            ) : null}

            <QuantitySelector
              value={qty}
              onChange={setQty}
              min={Math.max(1, resolution?.displayMoq ?? 1)}
              max={qtyMax}
            />
          </View>
        </ScreenReveal>

        {/* Attributes (internal `_`-prefixed staff keys filtered out) */}
        {attributes.length > 0 && (
          <ScreenReveal delay={160}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{locale === "so" ? "Faahfaahin dheeraad ah" : "Details"}</Text>
              <View style={styles.attrGrid}>
                {attributes.map(([key, val]) => (
                  <View key={key} style={styles.attrRow}>
                    <View style={styles.attrTile}>
                      <Text style={styles.attrKey} numberOfLines={1}>
                        {key}
                      </Text>
                      <Text style={styles.attrValue} numberOfLines={3}>
                        {val}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          </ScreenReveal>
        )}

        {/* Description */}
        {description ? (
          <ScreenReveal delay={180}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>{t("product.description")}</Text>
              <Text style={styles.descText} numberOfLines={descExpanded ? undefined : 4}>
                {description}
              </Text>
              {description.length > 180 && (
                <GlassPressable
                  onPress={() => setDescExpanded(!descExpanded)}
                  accessibilityState={{ expanded: descExpanded }}
                  style={styles.expandBtn}
                >
                  <Text style={styles.expandText}>
                    {descExpanded
                      ? locale === "so"
                        ? "Yaree"
                        : "Show Less"
                      : locale === "so"
                        ? "Akhri wax dheeraad ah"
                        : "Read More"}
                  </Text>
                  {descExpanded ? (
                    <ChevronUp size={16} color={COLORS.primary} />
                  ) : (
                    <ChevronDown size={16} color={COLORS.primary} />
                  )}
                </GlassPressable>
              )}
            </View>
          </ScreenReveal>
        ) : null}

        <AiTranslateCard
          productId={id}
          title={product.title_original || product.title_english}
          description={product.description_original}
        />
      </ScrollView>

      {/* The dock participates in layout so wrapped labels never cover the last action. */}
      <View style={styles.bottomBar}>
        <GlassFace radius={33} />
        {orderable ? (
          <>
            <GlassPressable tone="primary" style={styles.buyNowBtn} onPress={() => addProduct(true)} accessibilityRole="button">
              <Text style={styles.buyNowText}>{user?.id ? t("product.buyNow") : locale === "so" ? "Soo gal si aad u iibsato" : "Sign in to buy"}</Text>
            </GlassPressable>
            {!!user?.id && <GlassPressable tone="dark" style={styles.addToCartBtn} onPress={() => addProduct(false)} accessibilityRole="button">
              <Text style={styles.addToCartText}>{t("product.addToCart")}</Text>
            </GlassPressable>}
          </>
        ) : (
          <GlassPressable tone="primary" style={styles.buyNowBtn} onPress={requestQuote} accessibilityRole="button">
            <Text style={styles.buyNowText}>{locale === "so" ? "Codso qiime" : "Request a quote"}</Text>
          </GlassPressable>
        )}
        <GlassPressable tone="whatsapp"
          style={styles.whatsappBtn}
          onPress={handleWhatsAppOrder}
          accessibilityRole="button"
          accessibilityLabel={locale === "so" ? "Ku dalbo WhatsApp" : "Order on WhatsApp"}
        >
          <MessageCircle size={22} color={COLORS.black} />
        </GlassPressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  sample: { width: "100%", maxWidth: 440, aspectRatio: 1, borderRadius: RADIUS.xl, backgroundColor: COLORS.softOrange },
  placeholderWrap: { alignItems: "center", padding: SPACING.lg, gap: 8 },
  placeholderImage: { width: 88, height: 88 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: 9,
    alignSelf: "center", width: "100%", maxWidth: 650,
  },
  headerBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  headerTitle: { letterSpacing: -0.35, fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, flexShrink: 1, marginHorizontal: SPACING.sm },
  scroll: { flex: 1 },
  scrollContent: { width: "100%", alignSelf: "center", maxWidth: 650, paddingBottom: 22 },
  infoCard: {
    padding: SPACING.lg,
    backgroundColor: COLORS.white,
    marginTop: SPACING.sm,
    marginHorizontal: SPACING.md,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  productName: {
    fontSize: 21,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    lineHeight: 27,
    letterSpacing: -0.55,
    marginTop: SPACING.sm,
  },
  provenanceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    flexWrap: "wrap",
  },
  categoryPill: {
    backgroundColor: COLORS.gray50,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    maxWidth: "55%",
  },
  categoryPillText: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  priceRow: {
    flexDirection: "row", flexWrap: "wrap", gap: 8,
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: SPACING.md,
  },
  priceBlock: { flexDirection: "column", flexShrink: 1, maxWidth: "100%" },
  usdLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: SPACING.xs },
  price: { fontSize: 29, fontFamily: FONTS.bold, color: COLORS.primaryDark, letterSpacing: -0.8, fontVariant: ["tabular-nums"] },
  estTag: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.textMuted },
  priceCNY: { fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  stockWrap: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 17, paddingHorizontal: 10, paddingVertical: 7 },
  stockDot: { width: 7, height: 7, borderRadius: 3.5 },
  stockText: { fontSize: 12, fontFamily: FONTS.semibold },
  statStrip: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: SPACING.lg,
    backgroundColor: COLORS.gray50,
    borderRadius: RADIUS.lg,
    paddingVertical: SPACING.md,
  },
  statCell: { flex: 1, alignItems: "center", gap: 2 },
  statDivider: { width: StyleSheet.hairlineWidth, height: 26, backgroundColor: COLORS.gray300 },
  statValueRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  statValue: { flexShrink: 1, fontSize: 15, fontFamily: FONTS.bold, color: COLORS.black },
  statLabel: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.textMuted },
  provenanceNote: {
    fontSize: 11,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
    marginTop: SPACING.sm,
    textAlign: "center",
  },
  platformBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.softOrange,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  platformText: { flexShrink: 1, fontSize: 11, fontFamily: FONTS.bold, color: COLORS.primaryDark, textTransform: "uppercase", letterSpacing: 0.4 },
  shippingCard: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADIUS.lg,
  },
  shippingRow: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.sm },
  shippingBody: { flex: 1 },
  shippingLabel: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  shippingEstimate: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  shippingProtectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  shippingProtect: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary, flex: 1 },
  sectionCard: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginHorizontal: SPACING.md,
    marginTop: SPACING.md,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.md,
    letterSpacing: -0.1,
  },
  qtyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  moqBadge: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    color: COLORS.primaryDark,
    backgroundColor: COLORS.primaryBg,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    flexShrink: 1,
    textAlign: "right",
  },
  moqNote: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    marginTop: -SPACING.sm,
    marginBottom: SPACING.md,
  },
  qtyQuickLabel: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary, marginBottom: SPACING.sm },
  qtyQuickRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.md, flexWrap: "wrap" },
  qtyQuickBtn: {
    minWidth: 48, minHeight: 44, paddingVertical: 7,
    borderRadius: RADIUS.lg, shadowOpacity: .04, elevation: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.md,
  },
  qtyQuickBtnActive: { backgroundColor: COLORS.softOrange, borderColor: COLORS.primary },
  qtyQuickText: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  qtyQuickTextActive: { color: COLORS.primaryDark },
  packNote: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.info, marginBottom: SPACING.md },
  attrRow: { width: "50%", paddingRight: SPACING.sm, marginBottom: SPACING.sm },
  attrGrid: { flexDirection: "row", flexWrap: "wrap" },
  attrTile: {
    backgroundColor: COLORS.gray50,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: 52,
    justifyContent: "center",
  },
  attrKey: {
    fontSize: 10,
    color: COLORS.textMuted,
    fontFamily: FONTS.semibold,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  attrValue: { fontSize: 13, color: COLORS.black, fontFamily: FONTS.medium, lineHeight: 18 },
  descText: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 22 },
  expandBtn: {
    borderRadius: 22, paddingHorizontal: 14, alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: SPACING.sm,
    minHeight: 44,
    justifyContent: "center",
  },
  expandText: { flexShrink: 1, fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.primaryDark },
  bottomBar: {
    width: "95%", maxWidth: 628, alignSelf: "center", flexDirection: "row", gap: 8,
    padding: 7, borderRadius: 33, marginVertical: 7, borderWidth: 1, borderColor: COLORS.border, backgroundColor: "#FFFFFFED",
    shadowColor: "#552708", shadowOpacity: .13, shadowOffset: { width: 0, height: 3 }, shadowRadius: 13, elevation: 4,
  },
  buyNowBtn: {
    flex: 1.2, minHeight: 52, padding: 8, borderRadius: 26, justifyContent: "center", alignItems: "center",
  },
  requestPrice: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black },
  buyNowText: { fontSize: 15, fontFamily: FONTS.bold, textAlign: "center", color: COLORS.black },
  addToCartBtn: {
    flex: 1, minHeight: 52, padding: 8, borderRadius: 26, justifyContent: "center", alignItems: "center",
  },
  addToCartText: { textAlign: "center", fontSize: 15, fontFamily: FONTS.bold, color: COLORS.white },
  whatsappBtn: {
    width: 52, height: 52, alignSelf: "center", borderRadius: 26, justifyContent: "center", alignItems: "center",
  },
  // Loading / error / empty states
  stateWrap: {
    flexGrow: 1, paddingVertical: SPACING.lg,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: SPACING.xxl,
  },
  stateIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.lg,
  },
  stateTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: SPACING.sm, textAlign: "center" },
  stateSubtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: SPACING.xl,
    lineHeight: 20,
  },
  statePrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
  },
  statePrimaryText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.bold },
  stateSecondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.lg,
  },
  stateSecondaryText: { color: COLORS.primaryDark, fontSize: 14, fontFamily: FONTS.semibold },
  stateLink: { marginTop: 12, borderRadius: 22, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, minHeight: 44, justifyContent: "center" },
  stateLinkText: { color: COLORS.primaryDark, fontSize: 14, fontFamily: FONTS.semibold, textAlign: "center" },
});
