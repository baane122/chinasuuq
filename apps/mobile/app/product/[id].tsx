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
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { marketplaceLabel } from "@/lib/marketApi";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Star,
  ShoppingBag,
  MessageCircle,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Heart,
  Flame,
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
import { DEFAULT_CNY_PER_USD, useFx } from "@/lib/exchange";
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
  if (r.source === "manual")
    return locale === "so"
      ? "Dalabka ugu yar waxaa xaqiijiyay shaqaalahayaga"
      : "Confirmed by ChinaSuuq staff";
  if (r.source === "ai")
    return locale === "so" ? "Waxaa laga soo qaatay bogga alaabta" : "Extracted from the listing";
  if (r.source === "regex")
    return locale === "so" ? "Waxaa laga helay bogga alaabta" : "Detected from the listing";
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
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 380 || fontScale > 1.07;
  const so = locale === "so";
  const [selectedPhoto, setSelectedPhoto] = useState<string>();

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
  const order = useMemo(() => (product ? moqOrderRules(product, moqEvidence(product)) : null), [product]);
  const rules = order?.rules ?? null;
  const resolution = order?.resolution ?? null;
  const structure = order?.structure ?? null;

  /** Quick-buy amounts: the floor, carton multiples, every tier boundary. */
  const suggestedQtys = useMemo<number[]>(
    () => (rules ? getSuggestedQuantities(rules) : [1, 2, 5, 10]),
    [rules],
  );

  // The stepper ceiling has to clear a 5000-piece carton minimum.
  const qtyMax = useMemo(
    () => Math.max(999, resolution?.displayMoq ?? 1, ...suggestedQtys),
    [resolution?.displayMoq, suggestedQtys],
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
      .then((saved) => {
        if (version === favoriteVersion.current) setIsFavorite(saved);
      })
      .catch((e) => console.warn("[product] favorite state read failed", e));
    return () => {
      favoriteVersion.current++;
    };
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
            : "Check your connection and try again.",
        );
        return;
      }
      setIsFavorite(res.saved);
    } catch (e) {
      // The heart must not silently stay unchanged on a failed write.
      console.warn("[product] favourite toggle failed", e);
      Alert.alert(
        locale === "so" ? "Ma kaydsan karin" : "Could not save",
        locale === "so" ? "Hubi xiriirkaaga oo isku day mar kale." : "Check your connection and try again.",
      );
    } finally {
      setTogglingFav(false);
    }
  };

  const { photos, pick: reference } = useMemo(() => listingMedia(product ?? {}), [product]);
  const images = useMemo(() => {
    const all = [...photos];
    for (const group of variantGroups)
      for (const option of group.options) {
        if (option.image && /^https?:\/\//i.test(option.image)) all.push(option.image);
      }
    return [...new Set(all)];
  }, [photos, variantGroups]);

  // The yuan figure is the fact; derive USD from CNY at the live rate and keep
  // the stored snapshot only for CNY-less rows — matching ProductCard and the
  // cart so every surface agrees with the admin's one rate.
  const rate = Math.min(Math.max(Number(fx.cnyPerUsd) || DEFAULT_CNY_PER_USD, 2), 20);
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
    Alert.alert(locale === "so" ? "Waa lagu daray" : "Added to Cart", `${title} (×${qty})`, [
      { text: locale === "so" ? "Sii wad" : "Continue Shopping", style: "cancel" },
      { text: locale === "so" ? "Eeg Karada" : "View Cart", onPress: () => router.push("/cart") },
    ]);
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
          locale === "so" ? "Soo rakib WhatsApp." : "Please install WhatsApp to use this feature.",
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
        accessibilityLabel={
          isFavorite
            ? locale === "so"
              ? "Ka saar"
              : "Remove from wishlist"
            : locale === "so"
              ? "Kaydi"
              : "Save to wishlist"
        }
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
            <Text style={styles.statePrimaryText}>
              {locale === "so" ? "Isku day mar kale" : "Try again"}
            </Text>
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
          <GlassPressable tone="peach" style={styles.stateLink} onPress={() => router.push("/search")}>
            <Text style={styles.stateLinkText}>
              {locale === "so" ? "Raadi alaab kale" : "Browse other products"}
            </Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const pickId =
    reference?.id || (/^nalka led 5m$/i.test(product.title_somali?.trim()) ? "pick-led-strip" : undefined);
  const sample = reference?.image ?? (pickId ? pickIndex.byId.get(pickId)?.image : undefined);
  const orderable = usdPrice > 0 && product.stock_status !== "out_of_stock";
  const requestQuote = () => {
    const options = Object.entries(variantSelections).map(([key, value]) => key + ": " + value);
    const request = [displayTitle(product, locale), ...options, "ChinaSuuq · " + product.id].join("\n");
    void Linking.openURL(quoteUrl(SITE_URL, request, qty)).catch(() =>
      Alert.alert(
        locale === "so" ? "Bogga lama furi karo" : "Couldn’t open quote form",
        locale === "so" ? "Isku day mar kale ama adeegso WhatsApp." : "Please try again or use WhatsApp.",
      ),
    );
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
      <LinearGradient
        colors={["#FFF0DE", "#FFFBF6", "#FFFFFF"]}
        locations={[0, 0.44, 1]}
        style={StyleSheet.absoluteFill}
      />
      {header}

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <ScreenReveal>
          <ImageCarousel
            key={product.id}
            images={images}
            videoUrl={product.video}
            illustration={sample}
            selectedPhoto={selectedPhoto}
            pickId={pickId}
          />
        </ScreenReveal>

        <ScreenReveal delay={60}>
          <View style={styles.infoCard}>
            <View style={styles.provenanceRow}>
              <Text style={styles.platformText}>{marketplaceLabel(product.marketplace)}</Text>
              {!!product.category && (
                <Text style={styles.categoryPillText} numberOfLines={1}>
                  {product.category}
                </Text>
              )}
              <View
                style={[
                  styles.stockWrap,
                  {
                    backgroundColor:
                      product.stock_status === "in_stock" ? COLORS.successBg : COLORS.warningBg,
                  },
                ]}
              >
                <View style={[styles.stockDot, { backgroundColor: stockInfo.color }]} />
                <Text
                  style={[
                    styles.stockText,
                    { color: product.stock_status === "in_stock" ? "#096342" : "#854507" },
                  ]}
                >
                  {stockInfo.label}
                </Text>
              </View>
            </View>
            <Text accessibilityRole="header" style={styles.productName}>
              {displayTitle(product, locale)}
            </Text>
            <View style={styles.priceRow}>
              {usdPrice > 0 ? (
                <>
                  <Text style={styles.price}>{formatUSD(usdPrice)}</Text>
                  <Text style={styles.estTag}>{so ? "qiyaastii halkii xabbo" : "est. per piece"}</Text>
                </>
              ) : (
                <Text style={styles.requestPrice}>{so ? "Weydii qiimaha" : "Price on request"}</Text>
              )}
            </View>
            {product.price_cny_min > 0 && (
              <Text style={styles.priceCNY}>
                {cnyRange} · {so ? "qiimaha alaab-qeybiyaha" : "supplier price"}
              </Text>
            )}
            {(product.supplier_rating > 0 || !!salesLabel) && (
              <View style={styles.stats}>
                {product.supplier_rating > 0 && (
                  <View style={styles.statValueRow}>
                    <Star size={15} color="#DB7400" fill="#FFAA26" />
                    <Text style={styles.statValue}>{product.supplier_rating.toFixed(1)}</Text>
                    <Text style={styles.statLabel}>{so ? "Qiimayn" : "Rating"}</Text>
                  </View>
                )}
                {salesLabel && (
                  <View style={styles.statValueRow}>
                    <Flame size={15} color={COLORS.primaryDark} />
                    <Text style={styles.statLabel}>{salesLabel}</Text>
                  </View>
                )}
              </View>
            )}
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
                setSelectedPhoto(
                  variantGroups
                    .find((g) => g.name === groupName)
                    ?.options.find((o) => o.label === optionLabel)?.image,
                );
              }}
            />
          </ScreenReveal>
        )}

        {/* Quantity + MOQ + one honest price table */}
        <ScreenReveal delay={140}>
          <View style={styles.sectionCard}>
            <View style={styles.qtyHeader}>
              <Text style={styles.quantityTitle}>{t("product.quantity")}</Text>
              <QuantitySelector
                value={qty}
                onChange={setQty}
                min={Math.max(1, resolution?.displayMoq ?? 1)}
                max={qtyMax}
              />
            </View>
            {resolution && (
              <Text style={styles.moqNote}>
                {describeMoq(resolution, locale)}
                {!!resolution.raw && " · " + moqSourceLine(resolution, locale) + " · " + resolution.raw}
              </Text>
            )}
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
                {locale === "so"
                  ? `Sanduq kasta ${structure.packSize} xabbadood`
                  : `Sold in cartons of ${structure.packSize} pieces`}
              </Text>
            ) : null}

            <PriceTable
              tiers={rules?.tiers ?? []}
              fallbackUnitCny={product.price_cny_min}
              qty={qty}
              cnyPerUsd={fx.cnyPerUsd}
              locale={locale}
            />
          </View>
        </ScreenReveal>

        <ScreenReveal delay={155}>
          <LinearGradient
            colors={["#FFF9F1", "#FFE6CB", "#FFD2A9"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.shippingCard}
          >
            <View style={styles.shippingBody}>
              <Text style={styles.shippingLabel}>{t("product.shipping")}</Text>
              <Text style={styles.shippingEstimate}>
                {so
                  ? "Dooro rarka cirka ama badda marka aad dalbanayso."
                  : "Choose air or sea freight at checkout."}
              </Text>
              <View style={styles.shippingProtectRow}>
                <ShieldCheck size={16} color={COLORS.primaryDark} />
                <Text style={styles.shippingProtect}>
                  {so ? "Bixi rarka marka uu yimaado" : "Pay freight on arrival"}
                </Text>
              </View>
            </View>
            <Image
              source={require("../../assets/hargeisa/airlift.webp")}
              contentFit="contain"
              style={styles.airlift}
              accessible={false}
            />
          </LinearGradient>
        </ScreenReveal>

        {/* Attributes (internal `_`-prefixed staff keys filtered out) */}
        {attributes.length > 0 && (
          <ScreenReveal delay={160}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>
                {locale === "so" ? "Faahfaahin dheeraad ah" : "Details"}
              </Text>
              <View style={styles.attrGrid}>
                {attributes.map(([key, val]) => (
                  <View key={key} style={styles.attrRow}>
                    <View style={styles.attrTile}>
                      <Text style={styles.attrKey}>{key}</Text>
                      <Text style={styles.attrValue}>{val}</Text>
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
              <Text
                style={styles.descText}
                numberOfLines={descExpanded || description.length <= 180 ? undefined : 4}
              >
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
            <GlassPressable
              tone="primary"
              style={styles.buyNowBtn}
              onPress={() => addProduct(true)}
              accessibilityRole="button"
            >
              <Text style={styles.buyNowText}>
                {user?.id
                  ? t("product.buyNow")
                  : locale === "so"
                    ? "Soo gal si aad u iibsato"
                    : "Sign in to buy"}
              </Text>
            </GlassPressable>
            {!!user?.id && (
              <GlassPressable
                tone="dark"
                style={[styles.addToCartBtn, compact && styles.compactCart]}
                onPress={() => addProduct(false)}
                accessibilityRole="button"
                accessibilityLabel={t("product.addToCart")}
              >
                {compact ? (
                  <ShoppingBag size={21} color={COLORS.white} />
                ) : (
                  <Text style={styles.addToCartText}>{t("product.addToCart")}</Text>
                )}
              </GlassPressable>
            )}
          </>
        ) : (
          <GlassPressable
            tone="primary"
            style={styles.buyNowBtn}
            onPress={requestQuote}
            accessibilityRole="button"
          >
            <Text style={styles.buyNowText}>{locale === "so" ? "Codso qiime" : "Request a quote"}</Text>
          </GlassPressable>
        )}
        <GlassPressable
          tone="whatsapp"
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
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: 9,
    alignSelf: "center",
    width: "100%",
    maxWidth: 650,
  },
  headerBtn: { width: 44, height: 44, borderRadius: 22, justifyContent: "center", alignItems: "center" },
  headerTitle: {
    letterSpacing: -0.35,
    fontSize: 16,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    flexShrink: 1,
    marginHorizontal: SPACING.sm,
  },
  scroll: { flex: 1 },
  scrollContent: { width: "100%", alignSelf: "center", maxWidth: 650, paddingBottom: 22 },
  infoCard: { marginHorizontal: 16, paddingVertical: 16 },
  provenanceRow: { flexDirection: "row", alignItems: "center", gap: 9, flexWrap: "wrap" },
  platformText: {
    fontFamily: FONTS.bold,
    color: COLORS.primaryDark,
    fontSize: 13,
    paddingRight: 9,
    borderRightWidth: 1,
    borderRightColor: COLORS.gray300,
  },
  categoryPillText: { fontFamily: FONTS.medium, color: COLORS.textSecondary, fontSize: 12, flexShrink: 1 },
  stockWrap: {
    flexDirection: "row",
    marginLeft: "auto",
    alignItems: "center",
    gap: 6,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  stockDot: { width: 6, height: 6, borderRadius: 3 },
  stockText: { fontSize: 11, fontFamily: FONTS.semibold },
  productName: {
    fontFamily: FONTS.bold,
    letterSpacing: -0.8,
    color: COLORS.black,
    fontSize: 24,
    lineHeight: 30,
    marginTop: 6,
  },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 7, flexWrap: "wrap", marginTop: 7 },
  price: {
    fontFamily: FONTS.bold,
    fontSize: 30,
    letterSpacing: -1.2,
    color: COLORS.primaryDark,
    fontVariant: ["tabular-nums"],
  },
  estTag: { fontFamily: FONTS.medium, color: COLORS.textMuted, fontSize: 12 },
  priceCNY: { fontFamily: FONTS.medium, fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    rowGap: 5,
    flexWrap: "wrap",
    marginTop: 12,
  },
  statValueRow: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  statValue: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.black },
  statLabel: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary, flexShrink: 1 },
  shippingCard: {
    marginHorizontal: 16,
    borderRadius: 22,
    padding: 16,
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderColor: "#FFD8B6",
  },
  shippingBody: { flex: 1, gap: 5 },
  shippingLabel: { fontFamily: FONTS.bold, fontSize: 15, letterSpacing: -0.3, color: COLORS.black },
  shippingEstimate: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: COLORS.gray700 },
  shippingProtectRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  shippingProtect: { fontFamily: FONTS.semibold, color: COLORS.primaryDark, fontSize: 12, flex: 1 },
  airlift: { width: "27%", maxWidth: 120, aspectRatio: 1 },
  sectionCard: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginHorizontal: SPACING.lg,
    marginTop: 6,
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
    flexWrap: "wrap",
    gap: 7,
    alignItems: "center",
    justifyContent: "space-between",
  },
  quantityTitle: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 18, letterSpacing: -0.4 },
  moqNote: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    marginTop: 8,
    marginBottom: 12,
  },
  qtyQuickRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.md, flexWrap: "wrap" },
  qtyQuickBtn: {
    minWidth: 49,
    flexGrow: 1,
    minHeight: 44,
    paddingVertical: 7,
    borderRadius: RADIUS.lg,
    shadowOpacity: 0.04,
    elevation: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.sm,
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
    borderRadius: 22,
    paddingHorizontal: 14,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: SPACING.sm,
    minHeight: 44,
    justifyContent: "center",
  },
  expandText: { flexShrink: 1, fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.primaryDark },
  bottomBar: {
    width: "95%",
    maxWidth: 628,
    alignSelf: "center",
    flexDirection: "row",
    gap: 8,
    padding: 7,
    borderRadius: 33,
    marginVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: "#FFFFFFED",
    shadowColor: "#552708",
    shadowOpacity: 0.13,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 13,
    elevation: 4,
  },
  buyNowBtn: {
    flex: 1,
    minHeight: 52,
    padding: 8,
    borderRadius: 26,
    justifyContent: "center",
    alignItems: "center",
  },
  requestPrice: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black },
  buyNowText: { fontSize: 15, fontFamily: FONTS.bold, textAlign: "center", color: COLORS.black },
  addToCartBtn: {
    flex: 1,
    minHeight: 52,
    padding: 8,
    borderRadius: 26,
    justifyContent: "center",
    alignItems: "center",
  },
  compactCart: { flex: 0, width: 52 },
  addToCartText: { textAlign: "center", fontSize: 15, fontFamily: FONTS.bold, color: COLORS.white },
  whatsappBtn: {
    width: 52,
    height: 52,
    alignSelf: "center",
    borderRadius: 26,
    justifyContent: "center",
    alignItems: "center",
  },
  // Loading / error / empty states
  stateWrap: {
    flexGrow: 1,
    paddingVertical: SPACING.lg,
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
  stateTitle: {
    fontSize: 18,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.sm,
    textAlign: "center",
  },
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
  stateLink: {
    marginTop: 12,
    borderRadius: 22,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    minHeight: 44,
    justifyContent: "center",
  },
  stateLinkText: {
    color: COLORS.primaryDark,
    fontSize: 14,
    fontFamily: FONTS.semibold,
    textAlign: "center",
  },
});
