import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ArrowLeft, MessageCircle, Store } from "lucide-react-native";
import { usePathname, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import CartItem from "@/components/cart/CartItem";
import EmptyCart from "@/components/cart/EmptyCart";
import { refreshFx, useFx } from "@/lib/exchange";
import { destination, type Destination, type FreightMode } from "@/lib/basketPricing";
import { reviewBasket } from "@/lib/basketReview";
import { BasketFigures, BasketReviewSheet, DeliveryPicker } from "@/components/cart/BasketReview";
import type { Marketplace } from "@/types";
import { moqOrderRules, describeMoq } from "@/lib/moqIngest";
import { validateCartItem } from "@/lib/cartValidation";
import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";

const MARKET_NAMES: Record<string, string> = {
  "1688": "1688.com",
  taobao: "Taobao",
  yiwugo: "YiwuGo",
  chinagoods: "ChinaGoods",
  chinasuuq: "ChinaSuuq Deals",
};

const MARKET_COLORS: Record<string, string> = {
  "1688": "#FF5000",
  taobao: "#FF7400",
  yiwugo: "#1A8CFF",
  chinagoods: "#E60012",
  chinasuuq: "#FF5A0A",
};

/**
 * The cart is where the customer's money is assembled, so it gets its own
 * boundary: a throw from one line row used to unwind past the tab bar to the
 * root fallback with no way back. Wrapped as a component (rather than around
 * the JSX) so every render path of the screen — empty cart, one marketplace,
 * many — is covered, and nothing the screen renders on success changes.
 */
export default function CartScreen() {
  return (
    <RouteErrorBoundary>
      <CartScreenContent />
    </RouteErrorBoundary>
  );
}

function CartScreenContent() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { t, locale } = useI18n();
  const items = useCartStore((s) => s.items);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const getMarketplaceCount = useCartStore((s) => s.getMarketplaceCount);
  const marketCount = getMarketplaceCount();
  const tab = usePathname().endsWith("/basket");
  const so = locale === "so";
  const { cnyPerUsd } = useFx();
  const [city, setCity] = useState<Destination>(() => destination(user?.city) ?? "Hargeisa");
  const [mode, setMode] = useState<FreightMode>("air");
  const [sharing, setSharing] = useState(false);
  const review = useMemo(() => reviewBasket(items, cnyPerUsd, city, mode, locale),
    [items, cnyPerUsd, city, mode, locale]);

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
        return { item, check, notes, index };
      }),
    [items, locale]
  );

  const blockedLines = lines.filter((l) => l.check.status === "needs_review").length;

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
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* Header */}
      <View style={styles.header}>
        {!tab && <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={so ? "Dib" : "Back"}
          style={styles.headerBtn}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            if (router.canGoBack()) router.back();
            else router.replace("/(tabs)/home");
          }}
          activeOpacity={0.7}
        >
          <ArrowLeft size={22} color={COLORS.black} />
        </TouchableOpacity>}
        <Text style={styles.headerTitle} accessibilityRole="header">{t("cart.title")}</Text>
        <View style={styles.countBadge}>
          <Text style={styles.countText}>
            {items.length} {t("cart.items")}
          </Text>
        </View>
      </View>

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
                    : "suuqyo la isku daray · hal baaski, hal checkout"}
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
                {groupLines.map(({ item, check, notes, index }) => (
                  <CartItem
                    key={item.id}
                    image={review.lines[index].image}
                    title={review.lines[index].title}
                    variant={review.lines[index].variant || (locale === "en" ? "Default" : "Caadi")}
                    quantity={item.quantity}
                    price={review.lines[index].each}
                    warning={check.problems[0] ?? null}
                    fixLabel={
                      check.fixTo && check.fixTo !== item.quantity
                        ? locale === "so"
                          ? `Waad ku qori ${check.fixTo}`
                          : `Set ${check.fixTo}`
                        : null
                    }
                    onFix={
                      check.fixTo && check.fixTo !== item.quantity
                        ? () => {
                            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                            updateQuantity(item.id, check.fixTo!);
                          }
                        : undefined
                    }
                    notes={notes}
                    onIncrease={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      updateQuantity(item.id, item.quantity + 1);
                    }}
                    onDecrease={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      updateQuantity(item.id, item.quantity - 1);
                    }}
                    onRemove={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      removeItem(item.id);
                    }}
                  />
                ))}
              </View>
            ))}
            <DeliveryPicker review={review} onCity={setCity} onMode={setMode} />
            <BasketFigures review={review} />
            <View style={styles.bottomSpacer} />
          </ScrollView>

          {/* Bottom Section */}
          <View style={styles.bottomSection}>
            {blockedLines > 0 && (
              <View style={styles.reviewStrip}>
                <Text style={styles.reviewStripText}>
                  {locale === "en"
                    ? `${blockedLines} ${blockedLines === 1 ? "line is" : "lines are"} below the supplier minimum — raise the quantities marked above`
                    : `${blockedLines} ${blockedLines === 1 ? "khad" : "khadad"} ayaa ka hooseeya tirada ugu yar — kordhi tirada la calaamadeeyay`}
                </Text>
              </View>
            )}

            {review.invalidQuantity && (
              <Text style={styles.reviewStripText}>{so ? "Hubi tirada alaabta." : "Check the quantities before continuing."}</Text>
            )}
            {canCheckout && (
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.checkoutBtn}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  router.push({ pathname: "/cart/checkout", params: { city, mode } });
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.checkoutText}>{t("cart.checkout")}</Text>
              </TouchableOpacity>
            )}
            {canReview ? (
              <TouchableOpacity style={styles.whatsappBtn} accessibilityRole="button"
                onPress={() => setSharing(true)} activeOpacity={0.8}>
                <MessageCircle size={19} color="#167347" />
                <Text style={styles.whatsappText}>{review.quote
                  ? so ? "WhatsApp ku codso qiime" : "Request a WhatsApp quote"
                  : so ? "Hubi WhatsApp iyo PDF" : "Review WhatsApp & PDF"}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity accessibilityRole="button" style={styles.checkoutBtn}
                onPress={() => router.push("/(tabs)/home")}>
                <Text style={styles.checkoutText}>{so ? "Sii wad iibka" : "Continue shopping"}</Text>
              </TouchableOpacity>
            )}
            {sharing && canReview && <BasketReviewSheet review={review} onClose={() => setSharing(false)} />}
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.warmWhite,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  headerTitle: { flex: 1, fontSize: 26, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -1 },
  countBadge: { backgroundColor: COLORS.softOrange, paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.pill },
  countText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  list: { padding: SPACING.lg, maxWidth: 700, width: "100%", alignSelf: "center" },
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
  multiText: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.black, flex: 1 },
  group: { marginBottom: SPACING.md },
  groupHeader: { flexDirection: "row", alignItems: "center", marginBottom: SPACING.sm, paddingHorizontal: SPACING.xs },
  groupDot: { width: 8, height: 8, borderRadius: 4, marginRight: SPACING.sm },
  groupName: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.textSecondary, flex: 1 },
  groupCount: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textMuted },
  bottomSection: {
    padding: SPACING.lg,
    paddingBottom: SPACING.lg,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    shadowColor: "#743B0F",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 6,
  },
  reviewStrip: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  reviewStripText: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  checkoutBtn: { minHeight: 50, padding: 10, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center", marginBottom: SPACING.sm },
  checkoutText: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center" },
  whatsappBtn: { minHeight: 48, padding: 10, borderRadius: RADIUS.lg, backgroundColor: "#ECF9F1", borderWidth: 1, borderColor: "#BFE7D1", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: SPACING.sm },
  whatsappText: { fontSize: 15, fontFamily: FONTS.semibold, color: "#167347", textAlign: "center", flexShrink: 1 },
  bottomSpacer: { height: 20 },
});
