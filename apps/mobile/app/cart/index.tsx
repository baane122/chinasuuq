import { TabWash } from "@/components/home/TabCanvas";
import { GlassPressable } from "@/components/ui/Glass";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Alert,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MessageCircle, Store } from "lucide-react-native";
import { useRouter, useSegments } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useCartStore, describeCartOptions } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import CartItem from "@/components/cart/CartItem";
import EmptyCart from "@/components/cart/EmptyCart";
import { readAddresses } from "@/db";
import { readShippingPref } from "@/lib/prefs";
import { refreshFx, useFx } from "@/lib/exchange";
import { destination, type Destination, type FreightMode } from "@/lib/basketPricing";
import { useBasketFee } from "@/lib/useBasketFee";
import { reviewBasket } from "@/lib/basketReview";
import { BasketFigures, BasketReviewSheet, DeliveryPicker } from "@/components/cart/BasketReview";
import type { CartItem as CartLine, Locale, Marketplace } from "@/types";
import { moqOrderRules, describeMoq } from "@/lib/moqIngest";
import { displayUnit, isMarketProduct, marketCartIssue, marketLineIssue, marketQuantity, MAX_MARKET_QUANTITY } from "@/lib/listingCart";
import { useEnglishCartItems } from "@/lib/useEnglishListings";
import { validateCartItem } from "@/lib/cartValidation";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";

const MARKET_NAMES: Record<string, string> = {
  "1688": "1688.com",
  alibaba: "Alibaba.com",
  taobao: "Taobao",
  yiwugo: "YiwuGo",
  chinagoods: "ChinaGoods",
  chinasuuq: "ChinaSuuq Deals",
};

const MARKET_COLORS: Record<string, string> = {
  "1688": "#FF5000",
  alibaba: "#FF6A00",
  taobao: "#FF7400",
  yiwugo: "#1A8CFF",
  chinagoods: "#E60012",
  chinasuuq: "#FF5A0A",
};

// A supplier may sell pairs, sets or cartons. Step through the supplier's
// units and repair an older, unaligned quantity in a single tap.
function marketControls(item: CartLine, locale: Locale) {
  const { product, quantity } = item;
  const { first, minimum, step, unit } = marketQuantity(product);
  const issue = marketCartIssue(item, locale);
  const notes: string[] = [];
  if (minimum !== null) {
    const so = locale === "so";
    const floor = (so ? "Dalabka ugu yar " : "Minimum order ") + minimum + " " + displayUnit(unit, minimum, so);
    const multiple = (so ? "ku dar " : "increments of ") + step + " " + displayUnit(unit, step, so);
    notes.push(step > 1 ? floor + " · " + multiple : floor);
  }
  const usable = (n: number) => minimum !== null && Number.isSafeInteger(n) && n >= first &&
    n <= MAX_MARKET_QUANTITY && !marketLineIssue(product, n, locale) ? n : null;
  const offset = (quantity - first) / step;
  const up = usable(first + Math.max(0, Math.floor(offset) + 1) * step);
  const down = usable(first + (Math.ceil(offset) - 1) * step);
  // Reapplying a valid quantity refreshes a stale tier without adding units.
  const fixTo = issue ? usable(quantity) ?? up ?? down ?? usable(first) : null;
  return {
    check: { status: issue ? "needs_review" : "valid", problems: issue ? [issue] : [], fixTo },
    notes, up, down,
  };
}

/**
 * The cart is where the customer's money is assembled, so it gets its own
 * boundary: a throw from one line row used to unwind past the tab bar to the
 * root fallback with no way back. Wrapped as a component (rather than around
 * the JSX) so every render path of the screen — empty cart, one marketplace,
 * many — is covered, and nothing the screen renders on success changes.
 */
export default function CartScreen() {
  const owner = useAuthStore(s => s.user?.id);
  return (
    <RouteErrorBoundary>
      <CartScreenContent key={owner ?? "guest"} />
    </RouteErrorBoundary>
  );
}

function CartScreenContent() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { t, locale } = useI18n();
  const savedItems = useCartStore((s) => s.items);
  const items = useEnglishCartItems(savedItems);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const getTotal = useCartStore((s) => s.getTotal);
  const getMarketplaceCount = useCartStore((s) => s.getMarketplaceCount);
  const total = getTotal();
  const marketCount = getMarketplaceCount();
  const { width, fontScale } = useWindowDimensions();
  const sideBySide = width >= 640 && fontScale <= 1.2;
  const tab = useSegments()[0] === "(tabs)";
  const so = locale === "so";
  const { cnyPerUsd } = useFx();
  const [suggestedCity, setSuggestedCity] = useState<Destination>(() => {
    const initial = destination(user?.city);
    return initial ? initial : "Hargeisa";
  });
  const [chosenCity, setCity] = useState<Destination>();
  const [suggestedMode, setSuggestedMode] = useState<FreightMode>("air");
  const [chosenMode, setMode] = useState<FreightMode>();
  const city = chosenCity ?? suggestedCity;
  const mode = chosenMode ?? suggestedMode;
  // Saved defaults can arrive after a user selection. Never replace a manual choice.
  useEffect(() => {
    if (!user?.id || !items.length) return;
    let active = true;
    void readAddresses(user.id).then(({ addresses }) => {
      const preferred = addresses.find(row => row.user_id === user.id && row.is_default);
      const saved = destination(preferred?.city);
      if (active && saved) setSuggestedCity(saved);
    }).catch(() => {});
    void readShippingPref().then(value => {
      if (active && value) setSuggestedMode(value);
    }).catch(() => {});
    return () => { active = false; };
  }, [user?.id, !!items.length]);
  const [sharing, setSharing] = useState(false);
  const {quote:feeQuote, failed:feeFailed, retry:retryFee} = useBasketFee(items,cnyPerUsd);
  const review = useMemo(() => reviewBasket(items, cnyPerUsd, city, mode, locale, feeQuote),
    [items, cnyPerUsd, city, mode, locale, feeQuote]);
  const checkingFee = review.basket.kind === "unquoted" && !feeFailed;

  // Opening the cart precedes money decisions: pull the live rate
  // (non-blocking — a failure keeps the last good cached value).
  useEffect(() => {
    refreshFx().catch(() => {});
  }, []);

  /**
   * Every line, re-checked against ITS OWN supplier rules. moqOrderRules() reads
   * the MOQ provenance the product was captured with (manual > confident machine
   * reading > stated minimum), so a 50-piece listing no longer sits in the cart
   * looking like a 1-piece purchase.
   */
  const lines = useMemo(
    () =>
      items.map((item, index) => {
        if (isMarketProduct(item.product)) {
          return { item, index, ...marketControls(item, locale) };
        }
        const { rules, resolution, structure } = moqOrderRules(
          item.product,
          item.product.moq_raw_text
        );
        const check = validateCartItem({
          itemId: item.id,
          quantity: item.quantity,
          rules,
          locale,
        });
        const notes: string[] = [];
        if (check.status === "valid" || check.status === "draft") {
          notes.push(describeMoq(resolution, locale));
        }
        if (structure.packSize) {
          notes.push(
            locale === "so"
              ? `Waa la iibiyaa sanduuqyo ${structure.packSize} xabbo ah`
              : `Sold in cartons of ${structure.packSize} pieces`
          );
        }
        // Next price break, from the ladder scraped off the listing.
        const next = rules.tiers.find((tr) => tr.minQty > item.quantity);
        if (next) {
          notes.push(
            locale === "so"
              ? `Ku dar ${next.minQty - item.quantity} → ¥${next.priceCny.toFixed(2)}/xabbo`
              : `Add ${next.minQty - item.quantity} more → ¥${next.priceCny.toFixed(2)}/pc`
          );
        }
        return { item, check, notes, index, up: item.quantity + 1, down: item.quantity - 1 };
      }),
    [items, locale]
  );

  const blockedLines = lines.filter((l) => l.check.status === "needs_review").length;
  const hasMarketItems = items.some(item => isMarketProduct(item.product));
  const marketBlocked = lines.some(l => isMarketProduct(l.item.product) && l.check.status === "needs_review");

  // Group items by marketplace
  const grouped = useMemo(() => {
    const byId = new Map(lines.map((l) => [l.item.id, l]));
    const map = new Map<Marketplace, typeof items>();
    for (const it of items) {
      const m = it.product.marketplace;
      if (!map.has(m)) map.set(m, []);
      map.get(m)!.push(it);
    }
    return Array.from(map.entries()).map(([mkt, mktItems]) => ({
      marketplace: mkt,
      lines: mktItems.map((it) => byId.get(it.id)!).filter(Boolean),
    }));
  }, [items, lines]);

  const canReview = items.length > 0 && !blockedLines && !review.invalidQuantity && review.basket.kind !== "short";
  const canCheckout = canReview && review.basket.kind === "ready";
  useEffect(() => {
    if (!canReview) setSharing(false);
  }, [canReview]);

  return (
    <SafeAreaView style={styles.container} edges={tab ? ["top", "left", "right"] : ["top", "bottom", "left", "right"]}>
      {tab && <TabWash />}
      {/* Header */}
      {tab ? <View style={styles.tabHeader}>
        <Text accessibilityRole="header" style={styles.heading}>{so ? "Dambiisha" : "Basket"}</Text>
        <View style={styles.countBadge}><Text style={styles.countText}>{total.items} {t("cart.items")}</Text></View>
      </View> : <ScreenHeader fallback="/(tabs)/home" action={
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{items.reduce((n, line) => n + line.quantity, 0)} {t("cart.items")}</Text>
        </View>
      }>{t("cart.title")}</ScreenHeader>}

      {items.length === 0 ? (
        <EmptyCart />
      ) : (
        <>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.list}
          >
            {/* Cross-marketplace summary strip */}
            {marketCount > 1 && (
              <View style={styles.multiStrip}>
                <Store size={15} color={COLORS.primary} />
                <Text style={styles.multiText}>
                  {marketCount}{" "}
                  {locale === "en"
                    ? "marketplaces combined · one cart, one checkout"
                    : "suuqyo la isku daray · hal dambiil, hal lacag bixin"}
                </Text>
              </View>
            )}

            {grouped.map(({ marketplace: mkt, lines: groupLines }) => (
              <View key={mkt} style={styles.group}>
                <View style={styles.groupHeader}>
                  <View style={[styles.groupDot, { backgroundColor: MARKET_COLORS[mkt] || COLORS.primary }]} />
                  <Text style={styles.groupName}>{MARKET_NAMES[mkt] || mkt}</Text>
                  <Text style={styles.groupCount}>{groupLines.length}</Text>
                </View>
                {groupLines.map(({ item, check, notes, index, up, down }) => (
                  <CartItem
                    key={item.id}
                    product={item.product}
                    title={(locale === "so" && item.product.title_somali) || item.product.title_english || item.product.title_somali || t("common.item")}
                    variant={describeCartOptions(item) || ""}
                    quantity={item.quantity}
                    price={isMarketProduct(item.product)
                      ? check.problems.length || review.basket.kind === "invalid"
                        ? so ? "Qiimaha waa la hubinayaa" : "Price pending review"
                        : `${review.lines[index].each} × ${item.quantity} ≈ ${review.lines[index].amount}`
                      : review.lines[index].each}
                    warning={check.problems[0] ?? null}
                    fixLabel={
                      check.fixTo === item.quantity
                        ? so ? "Dib u xisaabi" : "Recalculate"
                        : check.fixTo
                        ? locale === "so"
                          ? `Ka dhig ${check.fixTo}`
                          : `Set ${check.fixTo}`
                        : null
                    }
                    onFix={
                      check.fixTo
                        ? () => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            updateQuantity(item.id, check.fixTo!);
                          }
                        : undefined
                    }
                    notes={notes}
                    onIncrease={up === null ? undefined : () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      updateQuantity(item.id, up);
                    }}
                    onDecrease={down === null ? undefined : () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      updateQuantity(item.id, down);
                    }}
                    onRemove={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      Alert.alert(
                        locale === "so" ? "Ka saar dambiisha?" : "Remove from cart?",
                        (locale === "so" && item.product.title_somali) || item.product.title_english,
                        [
                          { text: t("common.cancel"), style: "cancel" },
                          { text: t("common.delete"), style: "destructive", onPress: () => removeItem(item.id) },
                        ]
                      );
                    }}
                  />
                ))}
              </View>
            ))}
            <DeliveryPicker review={review} onCity={setCity} onMode={setMode} />
            {!marketBlocked && <BasketFigures review={review} />}
            {hasMarketItems && <Text style={styles.reviewStripText}>
              {so ? "Qiimuhu waa qiyaas. ChinaSuuq ayaa hubinaysa qiimaha iyo kaydka ka hor iibka."
                : "Prices are estimates. ChinaSuuq checks supplier prices and stock before purchase."}
            </Text>}
            {!marketBlocked && feeFailed && <Text style={styles.reviewStripText}>
              {so ? "Khidmadda lama helin. Isku day mar kale ama codso qiime." : "Couldn’t load the fee. Retry or request a quote."}
            </Text>}
            <View style={styles.bottomSpacer} />
          </ScrollView>

          {/* Bottom Section */}
          <View style={styles.bottomSection}>
            {blockedLines > 0 && (
              <View style={styles.reviewStrip}>
                <Text style={styles.reviewStripText}>
                  {hasMarketItems
                    ? so ? "Hubi shuruudaha alaabta la calaamadeeyay ka hor intaadan dalban."
                      : "Check the highlighted supplier requirements before checkout."
                    : locale === "en"
                    ? `${blockedLines} ${blockedLines === 1 ? "item needs" : "items need"} a quantity change. Check the highlighted items.`
                    : `Tirada ${blockedLines} shay ayaa u baahan in wax laga beddelo. Hubi kuwa la calaamadeeyay.`}
                </Text>
              </View>
            )}

            <View style={[styles.actions, sideBySide && styles.actionsWide]}>
              {!marketBlocked && (checkingFee || feeFailed) && <GlassPressable tone="primary" disabled={checkingFee}
                style={[styles.checkoutBtn, sideBySide && styles.wideButton]} onPress={retryFee}>
                <Text style={styles.checkoutText}>{checkingFee ? (so ? "Waa la xisaabinayaa…" : "Calculating…")
                  : (so ? "Isku day mar kale" : "Retry fee")}</Text>
              </GlassPressable>}
              {canCheckout && <GlassPressable tone="primary"
                accessibilityRole="button"
                style={[styles.checkoutBtn, sideBySide && styles.wideButton]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  router.push({ pathname: "/cart/checkout", params: { ...(chosenCity ? { city } : {}), ...(chosenMode ? { mode } : {}) } });
                }}
              >
                <Text style={styles.checkoutText}>{t("cart.checkout")}</Text>
              </GlassPressable>}
              {checkingFee && !marketBlocked ? null : canReview ? (
                <GlassPressable style={[styles.whatsappBtn, sideBySide && styles.wideButton]} accessibilityRole="button"
                  onPress={() => setSharing(true)}>
                  <MessageCircle size={18} color="#167347" />
                  <Text style={styles.whatsappText}>{hasMarketItems && canCheckout
                    ? so ? "WhatsApp ka iibso" : "Buy on WhatsApp"
                    : review.quote
                    ? so ? "Codso qiime" : "Review quote request"
                    : so ? "Hubi WhatsApp iyo PDF" : "Review WhatsApp & PDF"}</Text>
                </GlassPressable>
              ) : (
                <GlassPressable tone="primary" accessibilityRole="button" style={[styles.checkoutBtn, sideBySide && styles.wideButton]}
                  onPress={() => router.push("/search")}>
                  <Text style={styles.checkoutText}>{so ? "Sii wad iibka" : "Continue shopping"}</Text>
                </GlassPressable>
              )}
            </View>
            {sharing && canReview && <BasketReviewSheet review={review} onClose={() => setSharing(false)} />}
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  countBadge: { backgroundColor: COLORS.softOrange, paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.pill },
  countText: { fontSize: 13, fontFamily: FONTS.semibold, color: "#A03604" },
  list: { padding: SPACING.lg, alignSelf: "center", maxWidth: 760, width: "100%" },
  multiStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.softOrange,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
  },
  multiText: { fontSize: 12, fontFamily: FONTS.semibold, color: "#A03604", flex: 1 },
  group: { marginBottom: SPACING.md },
  groupHeader: { flexDirection: "row", alignItems: "center", marginBottom: SPACING.sm, paddingHorizontal: SPACING.xs },
  groupDot: { width: 8, height: 8, borderRadius: 4, marginRight: SPACING.sm },
  groupName: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.textSecondary, flex: 1 },
  groupCount: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textMuted },
  actions: { gap: SPACING.sm },
  actionsWide: { flexDirection: "row" },
  wideButton: { flex: 1 },
  bottomSection: {
    width: "100%", maxWidth: 760, alignSelf: "center", borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    shadowColor: COLORS.black,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 6,
  },
  tabHeader: { width: "100%", maxWidth: 760, alignSelf: "center", gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, minHeight: 66, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { flexShrink: 1, fontSize: 28, letterSpacing: -1, color: COLORS.black, fontFamily: FONTS.bold },
  reviewStrip: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  reviewStripText: { fontSize: 12, fontFamily: FONTS.semibold, color: "#774009" },
  checkoutBtn: { minHeight: 50, padding: 10, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center" },
  checkoutText: { fontSize: 16, textAlign: "center", fontFamily: FONTS.bold, color: COLORS.black },
  whatsappBtn: { minHeight: 48, padding: 10, borderRadius: RADIUS.lg, backgroundColor: "#ECF9F1", borderWidth: 1, borderColor: "#BFE7D1", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: SPACING.sm },
  whatsappText: { textAlign: "center", flexShrink: 1, fontSize: 15, fontFamily: FONTS.semibold, color: "#167347" },
  bottomSpacer: { height: 20 },
});
