import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useMemo } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Linking,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MessageCircle, Store } from "lucide-react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS, whatsappOrderLink } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useCartStore, describeCartOptions } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import CartItem from "@/components/cart/CartItem";
import EmptyCart from "@/components/cart/EmptyCart";
import { buildCartOrderMessage, formatUSD } from "@/lib/utils";
import { refreshFx } from "@/lib/exchange";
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

export function CartScreenContent({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { t, locale } = useI18n();
  const items = useCartStore((s) => s.items);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const getTotal = useCartStore((s) => s.getTotal);
  const getMarketplaceCount = useCartStore((s) => s.getMarketplaceCount);
  const total = getTotal();
  const marketCount = getMarketplaceCount();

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
      items.map((item) => {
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
        return { item, check, notes };
      }),
    [items, locale]
  );

  const blockedLines = lines.filter((l) => l.check.status === "needs_review").length;

  // The WhatsApp handoff describes THIS basket, not a blank template.
  const whatsappMessage = useMemo(
    () =>
      buildCartOrderMessage(
        items.map((it) => ({
          title: it.product.title_english || it.product.title_original,
          quantity: it.quantity,
          priceUsd: it.price_usd_estimated,
        })),
        total.subtotalUSD
      ),
    [items, total.subtotalUSD]
  );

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

  // Shipping estimate comment removed — no cost calc in cart

  const handleWhatsAppOrder = async () => {
    try {
      const url = whatsappOrderLink(whatsappMessage);
      await Linking.openURL(url);
    } catch {
      Alert.alert(
        locale === "en" ? "Error" : "Khalad",
        locale === "en" ? "Unable to open WhatsApp." : "WhatsApp la furi waayay."
      );
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={embedded ? [] : ["top", "bottom"]}>
      {/* Header */}
      {!embedded && <ScreenHeader fallback="/(tabs)/home" action={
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
                {groupLines.map(({ item, check, notes }) => (
                  <CartItem
                    key={item.id}
                    image={item.product.images?.[0] || ""}
                    title={(locale === "so" && item.product.title_somali) || item.product.title_english || item.product.title_somali || t("common.item")}
                    variant={describeCartOptions(item) || ""}
                    quantity={item.quantity}
                    price={formatUSD(item.price_usd_estimated)}
                    warning={check.problems[0] ?? null}
                    fixLabel={
                      check.fixTo && check.fixTo !== item.quantity
                        ? locale === "so"
                          ? `Ka dhig ${check.fixTo}`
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
            <View style={styles.bottomSpacer} />
          </ScrollView>

          {/* Bottom Section */}
          <View style={styles.bottomSection}>
            {blockedLines > 0 && (
              <View style={styles.reviewStrip}>
                <Text style={styles.reviewStripText}>
                  {locale === "en"
                    ? `${blockedLines} ${blockedLines === 1 ? "item needs" : "items need"} a quantity change. Check the highlighted items.`
                    : `Tirada ${blockedLines} shay ayaa u baahan in wax laga beddelo. Hubi kuwa la calaamadeeyay.`}
                </Text>
              </View>
            )}

            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>{t("cart.subtotal")}</Text>
              <Text style={styles.totalPrice}>{formatUSD(total.subtotalUSD)}</Text>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ disabled: blockedLines > 0 }}
              disabled={blockedLines > 0}
              style={[styles.checkoutBtn, blockedLines > 0 && { backgroundColor: COLORS.gray200 }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                router.push("/cart/checkout");
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.checkoutText}>{t("cart.checkout")}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.whatsappBtn}
              onPress={handleWhatsAppOrder}
              activeOpacity={0.8}
            >
              <MessageCircle size={18} color={COLORS.white} />
              <Text style={styles.whatsappText}>{t("cart.whatsapp")}</Text>
            </TouchableOpacity>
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
  list: { padding: SPACING.lg },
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
  bottomSection: {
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
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: SPACING.md },
  totalLabel: { fontSize: 16, fontFamily: FONTS.semibold, color: COLORS.black },
  totalPrice: { fontSize: 22, fontFamily: FONTS.bold, color: COLORS.black },
  reviewStrip: {
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  reviewStripText: { fontSize: 12, fontFamily: FONTS.semibold, color: "#774009" },
  checkoutBtn: { minHeight: 50, padding: 10, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center", marginBottom: SPACING.sm },
  checkoutText: { fontSize: 16, textAlign: "center", fontFamily: FONTS.bold, color: COLORS.black },
  whatsappBtn: { minHeight: 48, padding: 10, borderRadius: RADIUS.lg, backgroundColor: COLORS.darkSurface, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: SPACING.sm },
  whatsappText: { textAlign: "center", flexShrink: 1, fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.white },
  bottomSpacer: { height: 20 },
});
