import React, { useState, useCallback, useEffect, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  TouchableOpacity,
  Linking,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import {
  Package,
  Trash2,
  Minus,
  Plus,
  MessageCircle,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS, whatsappOrderLink } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { getOrders, getOrdersByUser } from "@/db/index";
import type { LocalOrder } from "@/db/index";
import { useAuthStore } from "@/store/auth";
import { OrderCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorState } from "@/components/ui/ErrorState";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { useCartStore } from "@/store/cart";
import { formatUSD } from "@/lib/utils";
import { FloatingCartButton } from "@/components/cart/FloatingCartButton";
import { ActiveOrderCard } from "@/components/orders/ActiveOrderCard";
import { MARKETPLACES } from "@/lib/marketplaces";

type TabId = "cart" | "orders" | "tracking";

const EMPTY_ART = {
  cart: require("../../assets/hargeisa/screens-empty_cart.webp"),
  orders: require("../../assets/hargeisa/screens-empty_orders.webp"),
  tracking: require("../../assets/hargeisa/screens-tracking.webp"),
};

const ACTIVE_STATUSES = [
  "pending", "confirmed", "purchasing", "purchased",
  "in_transit_china", "warehouse", "inspection", "consolidated",
  "shipped", "in_transit", "arrived_somalia", "customs",
  "ready_for_pickup", "out_for_delivery",
];
const HISTORY_STATUSES = ["delivered", "cancelled"];

// Status pill metadata for every order status (brand-tinted)
const STATUS_META: Record<string, { en: string; so: string; color: string; bg: string }> = {
  pending: { en: "Pending", so: "La sugayo", color: COLORS.warning, bg: COLORS.warningBg },
  confirmed: { en: "Confirmed", so: "La xaqiijiyay", color: COLORS.info, bg: COLORS.infoBg },
  purchasing: { en: "Purchasing", so: "Iibsiga", color: COLORS.primary, bg: COLORS.primaryBg },
  purchased: { en: "Purchased", so: "La iibsaday", color: COLORS.primary, bg: COLORS.primaryBg },
  in_transit_china: { en: "China Transit", so: "Socda China", color: COLORS.info, bg: COLORS.infoBg },
  warehouse: { en: "Warehouse", so: "Makhaazad", color: COLORS.gray600, bg: COLORS.gray100 },
  inspection: { en: "Inspection", so: "Baaritaan", color: COLORS.warning, bg: COLORS.warningBg },
  consolidated: { en: "Consolidated", so: "La wadajiriyay", color: COLORS.primary, bg: COLORS.primaryBg },
  shipped: { en: "Shipped", so: "La dirray", color: COLORS.info, bg: COLORS.infoBg },
  in_transit: { en: "In Transit", so: "Socda", color: COLORS.info, bg: COLORS.infoBg },
  arrived_somalia: { en: "Arrived", so: "Yimid", color: COLORS.success, bg: COLORS.successBg },
  customs: { en: "Customs", so: "Caado", color: COLORS.warning, bg: COLORS.warningBg },
  ready_for_pickup: { en: "Ready", so: "Diyaar", color: COLORS.success, bg: COLORS.successBg },
  out_for_delivery: { en: "Out for Delivery", so: "La gooynayo", color: COLORS.primary, bg: COLORS.primaryBg },
  delivered: { en: "Delivered", so: "La gaarsiisay", color: COLORS.success, bg: COLORS.successBg },
  cancelled: { en: "Cancelled", so: "La joojiyay", color: COLORS.error, bg: COLORS.errorBg },
};

type OrderFilter = "all" | "active" | "history";

// Marketplace lookup for icons
const MARKET_ICON: Record<string, any> = {};
MARKETPLACES.forEach((m) => { MARKET_ICON[m.id] = m.icon; });

export default function OrdersScreen() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>("orders");

  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  // A failed read must not look like "you have no orders" — see ErrorState.
  const [loadError, setLoadError] = useState<any>(null);

  const cartItems = useCartStore((s) => s.items);
  const cartGetTotal = useCartStore((s) => s.getTotal);
  const cartTotal = cartGetTotal();
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);

  const authUser = useAuthStore((s) => s.user);

  const loadOrders = useCallback(async () => {
    try {
      const data = authUser?.id
        ? await getOrdersByUser(authUser.id)
        : await getOrders();
      const sorted = [...data].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setOrders(sorted);
      setLoadError(null);
    } catch (e) {
      console.warn("[orders] load failed", e);
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, [authUser?.id]);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadOrders();
    setRefreshing(false);
  }, [loadOrders]);

  const activeOrders = orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const historyOrders = orders.filter((o) => HISTORY_STATUSES.includes(o.status));
  const deliveredCount = historyOrders.filter((o) => o.status === "delivered").length;
  const totalSpent = orders.reduce((sum, o) => sum + (o.total_usd || 0), 0);
  const visibleOrders =
    orderFilter === "all" ? orders : orderFilter === "active" ? activeOrders : historyOrders;

  // Group cart items by marketplace
  const cartGrouped = useMemo(() => {
    const map = new Map<string, typeof cartItems>();
    for (const it of cartItems) {
      const m = it.product.marketplace;
      if (!map.has(m)) map.set(m, []);
      map.get(m)!.push(it);
    }
    return Array.from(map.entries());
  }, [cartItems]);

  const l = (en: string, so: string) => (locale === "en" ? en : so);

  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: "cart", label: l("Cart", "Gaariga"), count: cartItems.length || undefined },
    { id: "orders", label: l("Orders", "Dalabka"), count: orders.length || undefined },
    { id: "tracking", label: l("Tracking", "Raadinta"), count: activeOrders.length || undefined },
  ];

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.container} edges={["top"]}>
        {/* ── Header ── */}
        <View style={styles.header}>
          <Text style={styles.headerTitle} accessibilityRole="header">{l("My Orders", "Dalabkayga")}</Text>
        </View>

        {/* ── Tab Bar ── */}
        <View style={styles.tabBar}>
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                style={[styles.tab, isActive && styles.tabActive]}
                activeOpacity={0.7}
                onPress={() => {
                  Haptics.selectionAsync();
                  setActiveTab(tab.id);
                }}
              >
                <Text style={[styles.tabText, isActive && styles.tabTextActive]}>
                  {tab.label}
                </Text>
                {tab.count != null && (
                  <View style={[styles.tabBadge, isActive && styles.tabBadgeActive]}>
                    <Text style={[styles.tabBadgeText, isActive && styles.tabBadgeTextActive]}>
                      {tab.count}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Content ── */}
        {activeTab === "cart" && (
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {cartItems.length === 0 ? (
              <View style={styles.emptyState}>
                <Image source={EMPTY_ART.cart} style={styles.emptyArt} contentFit="contain" accessible={false} />
                <Text style={styles.emptyTitle}>{l("Cart is empty", "Gaariga waa madhan yahay")}</Text>
                <Text style={styles.emptySub}>
                  {l("Browse products and add them to your cart", "Eeg alaabta ku dar gaarigaaga")}
                </Text>
                <TouchableOpacity
                  style={styles.emptyBtn}
                  accessibilityRole="button"
                  onPress={() => router.push("/(tabs)/markets")}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyBtnText}>{l("Start Shopping", "Bilow Iibsiga")}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {/* Total */}
                <View style={styles.totalBar}>
                  <Text style={styles.totalLabel}>{l("Total", "Wadarta")}</Text>
                  <Text style={styles.totalValue}>{formatUSD(cartTotal.subtotalUSD)}</Text>
                </View>

                {/* Cart items — same card style as markets */}
                {cartItems.map((item) => {
                  const img = item.product.images?.[0];
                  const mName = item.product.marketplace;
                  return (
                    <View key={`${item.product_id}-${item.id}`} style={styles.card}>
                      {/* Product image */}
                      <View style={styles.cardIconWrap}>
                        {img ? (
                          <Image source={{ uri: img }} style={styles.cardIcon} contentFit="cover" transition={120} />
                        ) : (
                          <View style={[styles.cardIcon, styles.cardIconFallback]}>
                            <Package size={23} color={COLORS.primary} />
                          </View>
                        )}
                      </View>

                      {/* Info */}
                      <View style={styles.cardInfo}>
                        <Text style={styles.cardName} numberOfLines={1}>
                          {item.product.title_english || item.product.title_original}
                        </Text>
                        <View style={styles.cardMetaRow}>
                          <Text style={styles.cardMeta}>{mName}</Text>
                          <Text style={styles.cardPrice}>{formatUSD(item.price_usd_estimated * item.quantity)}</Text>
                        </View>
                        {/* Qty controls */}
                        <View style={styles.qtyRow}>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={l("Decrease quantity", "Yaree tirada")}
                            style={styles.qtyBtn}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={() => updateQuantity(item.id, Math.max(1, item.quantity - 1))}>
                            <Minus size={16} color={COLORS.textSecondary} />
                          </TouchableOpacity>
                          <Text style={styles.qtyVal}>{item.quantity}</Text>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={l("Increase quantity", "Kordhi tirada")}
                            style={styles.qtyBtn}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={() => updateQuantity(item.id, item.quantity + 1)}>
                            <Plus size={16} color={COLORS.textSecondary} />
                          </TouchableOpacity>
                          <View style={{ flex: 1 }} />
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={l("Remove item", "Ka saar alaabta")}
                            style={styles.qtyBtnDanger}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            onPress={() => removeItem(item.id)}>
                            <Trash2 size={16} color={COLORS.error} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  );
                })}

                {/* Bottom actions */}
                <View style={styles.bottomActions}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={styles.checkoutBtn}
                    activeOpacity={0.8}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      router.push("/cart/checkout");
                    }}
                  >
                    <Text style={styles.checkoutBtnText}>{l("Buy Now · Bixi Hadda", "Buy Now · Bixi Hadda")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={styles.whatsappBtn}
                    activeOpacity={0.8}
                    onPress={() => {
                      const items = cartItems.map((i) =>
                        `• ${i.product.title_english || i.product.title_original} x${i.quantity} — ${formatUSD(i.price_usd_estimated * i.quantity)}`
                      ).join("\n");
                      const msg = `🛒 *ChinaSuuq Order*\n\n${items}\n\n💰 Total: ${formatUSD(cartTotal.subtotalUSD)}`;
                      Linking.openURL(whatsappOrderLink(msg));
                    }}
                  >
                    <MessageCircle size={18} color="#167347" />
                    <Text style={styles.whatsappBtnText}>{l("WhatsApp Order", "Dalab WhatsApp")}</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
            <View style={{ height: 120 }} />
          </ScrollView>
        )}

        {activeTab === "orders" && (
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
            }
          >
            {loading ? (
              <>
                <OrderCardSkeleton />
                <OrderCardSkeleton />
              </>
            ) : loadError && orders.length === 0 ? (
              <ErrorState
                error={loadError}
                body={l(
                  "Your orders are still on this device — this is the connection, not your account.",
                  "Dalabyadaada weli waxay ku jiraan taleefanka — waa xiriirka, ma aha akoonkaaga."
                )}
                onRetry={loadOrders}
              />
            ) : orders.length === 0 ? (
              <View style={styles.emptyState}>
                <Image source={EMPTY_ART.orders} style={styles.emptyArt} contentFit="contain" accessible={false} />
                <Text style={styles.emptyTitle}>{l("No orders yet", "Weli dalab ma jiro")}</Text>
                <Text style={styles.emptySub}>
                  {l("Place an order to see it here", "Samee dalab si aad u aragto")}
                </Text>
                <TouchableOpacity accessibilityRole="button" style={styles.emptyBtn} onPress={() => router.push("/(tabs)/markets")} activeOpacity={0.8}>
                  <Text style={styles.emptyBtnText}>{l("Start Shopping", "Bilow Iibsiga")}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                {/* Stats strip */}
                <View style={styles.statsRow}>
                  <View style={[styles.statTile, { backgroundColor: COLORS.primaryBg }]}>
                    <Text style={styles.statValue}>{activeOrders.length}</Text>
                    <Text style={styles.statLabel}>{l("In Progress", "Socda")}</Text>
                  </View>
                  <View style={[styles.statTile, { backgroundColor: COLORS.successBg }]}>
                    <Text style={[styles.statValue, { color: "#167347" }]}>{deliveredCount}</Text>
                    <Text style={styles.statLabel}>{l("Delivered", "La gaarsiisay")}</Text>
                  </View>
                  <View style={[styles.statTile, styles.statAmount]}>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatUSD(totalSpent)}
                    </Text>
                    <Text style={styles.statLabel}>{l("Total Spent", "Wadarta")}</Text>
                  </View>
                </View>

                {/* Filter chips */}
                <View style={styles.filterRow}>
                  {(
                    [
                      ["all", l("All", "Dhammaan")],
                      ["active", l("Active", "Socda")],
                      ["history", l("Completed", "Dhammaaday")],
                    ] as [OrderFilter, string][]
                  ).map(([f, label]) => (
                    <TouchableOpacity
                      key={f}
                      accessibilityRole="button"
                      accessibilityState={{ selected: orderFilter === f }}
                      style={[styles.filterChip, orderFilter === f && styles.filterChipActive]}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setOrderFilter(f);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.filterChipText, orderFilter === f && styles.filterChipTextActive]}>
                        {label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {visibleOrders.length === 0 ? (
                  <View style={styles.filterEmpty}>
                    <Text style={styles.filterEmptyText}>{l("Nothing here yet", "Weli wax ma jiro")}</Text>
                  </View>
                ) : (
                  visibleOrders.map((order) => {
                    const meta = STATUS_META[order.status] || STATUS_META.pending;
                    const isActive = ACTIVE_STATUSES.includes(order.status);
                    const itemCount = order.items.reduce((s, i) => s + i.quantity, 0);
                    const date = new Date(order.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    });
                    return (
                      <Pressable
                        key={order.id}
                        accessibilityRole="button"
                        style={({ pressed }) => [
                          styles.orderCard,
                          isActive && styles.orderCardActive,
                          pressed && styles.cardPressed,
                        ]}
                        onPress={() => router.push(`/orders/${order.id}`)}
                      >
                        {isActive && <View style={styles.orderAccent} />}
                        <View style={styles.orderTop}>
                          <Text style={styles.orderRef} numberOfLines={1}>
                            {order.reference}
                          </Text>
                          <View style={[styles.statusPill, { backgroundColor: meta.bg }]}>
                            <View style={[styles.statusDot, { backgroundColor: meta.color }]} />
                            <Text style={styles.statusText}>{l(meta.en, meta.so)}</Text>
                          </View>
                        </View>
                        <Text style={styles.orderItems} numberOfLines={1}>
                          {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join("  ·  ")}
                        </Text>
                        <View style={styles.orderBottom}>
                          <Text style={styles.orderDate}>
                            {date} · {order.shipping_method === "air" ? `✈️ ${l("Air", "Hawada")}` : `🚢 ${l("Sea", "Badda")}`} · {itemCount}{" "}
                            {l("items", "alab")}
                          </Text>
                          <Text style={styles.orderTotal}>${order.total_usd.toFixed(2)}</Text>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </>
            )}
            <View style={{ height: 120 }} />
          </ScrollView>
        )}

        {activeTab === "tracking" && (
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
            }
          >
            {loading ? (
              <>
                <OrderCardSkeleton />
                <OrderCardSkeleton />
              </>
            ) : activeOrders.length === 0 ? (
              <View style={styles.emptyState}>
                <Image source={EMPTY_ART.tracking} style={styles.emptyArt} contentFit="contain" accessible={false} />
                <Text style={styles.emptyTitle}>{l("Nothing in transit", "Wax socda ma jiro")}</Text>
                <Text style={styles.emptySub}>
                  {l("Active orders will appear here with live tracking", "Dalabka socda waxay halkan u soo muuqan doonaan")}
                </Text>
              </View>
            ) : (
              activeOrders.map((order, i) => (
                <ActiveOrderCard key={order.id} order={order} index={i} />
              ))
            )}
            <View style={{ height: 120 }} />
          </ScrollView>
        )}

        <FloatingCartButton />
      </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },

  /* ── Header ── */
  header: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 760,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    letterSpacing: -1.1,
  },

  /* ── Tab Bar ── */
  tabBar: {
    flexDirection: "row",
    alignSelf: "center",
    width: "91%",
    maxWidth: 728,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xs,
    marginBottom: SPACING.lg,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    minHeight: 44,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.lg,
  },
  tabActive: { backgroundColor: COLORS.softOrange },
  tabText: { flexShrink: 1, fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.textSecondary, textAlign: "center" },
  tabTextActive: { color: COLORS.black, fontFamily: FONTS.bold },
  tabBadge: {
    minWidth: 19, minHeight: 19, borderRadius: RADIUS.pill,
    backgroundColor: COLORS.warmWhite,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 5,
  },
  tabBadgeActive: { backgroundColor: COLORS.primary },
  tabBadgeText: { fontSize: 10, fontFamily: FONTS.bold, color: COLORS.gray500 },
  tabBadgeTextActive: { color: COLORS.black },

  /* ── Scroll ── */
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: SPACING.lg },

  /* ── Empty State ── */
  emptyState: {
    flexGrow: 1, justifyContent: "center", alignItems: "center",
    paddingVertical: SPACING.xxl, paddingHorizontal: SPACING.lg,
  },
  emptyArt: { width: 176, height: 166, marginBottom: SPACING.md },
  emptyTitle: {
    fontSize: 23, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center",
    letterSpacing: -0.8, marginBottom: SPACING.sm,
  },
  emptySub: {
    fontSize: 14, fontFamily: FONTS.regular, color: COLORS.textSecondary,
    textAlign: "center", maxWidth: 300, marginBottom: SPACING.xl, lineHeight: 21,
  },
  emptyBtn: {
    minHeight: 48, justifyContent: "center", backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md, borderRadius: RADIUS.pill,
  },
  emptyBtnText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.bold, textAlign: "center" },

  /* ═══ CARD (same as markets) ═══ */
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.md,
    gap: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  cardPressed: { opacity: 0.88, transform: [{ scale: 0.98 }] },
  cardIconWrap: {
    width: 66, height: 66, borderRadius: RADIUS.lg,
    alignItems: "center", justifyContent: "center",
    overflow: "hidden", flexShrink: 0,
    backgroundColor: COLORS.primaryBg,
  },
  cardIcon: { width: 66, height: 66, borderRadius: RADIUS.lg },
  cardIconFallback: { alignItems: "center", justifyContent: "center" },
  cardInfo: { flex: 1 },
  cardName: { fontSize: 14, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 2 },
  cardMetaRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 4, marginBottom: 4,
  },
  cardMeta: { fontSize: 11, color: COLORS.textMuted },
  cardPrice: { fontSize: 14, fontFamily: FONTS.bold, color: COLORS.black },
  cardArrow: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: COLORS.gray100,
    alignItems: "center", justifyContent: "center", flexShrink: 0,
  },

  /* ── Orders: stats + filters + brand cards ── */
  statsRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.md },
  statTile: {
    flex: 1, borderRadius: RADIUS.lg, paddingVertical: SPACING.md, paddingHorizontal: SPACING.sm,
    alignItems: "center", justifyContent: "center",
  },
  statAmount: { flex: 1.35, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border },
  statValue: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -0.4, marginBottom: 3 },
  statLabel: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.textSecondary, textAlign: "center" },

  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: SPACING.md },
  filterChip: {
    minHeight: 42, justifyContent: "center",
    paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.pill,
    backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border,
  },
  filterChipActive: { backgroundColor: COLORS.softOrange, borderColor: "#FFB880" },
  filterChipText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  filterChipTextActive: { color: COLORS.black },
  filterEmpty: {
    paddingVertical: SPACING.xxl, alignItems: "center", borderRadius: RADIUS.lg,
    backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border,
    borderStyle: "dashed",
  },
  filterEmptyText: { fontSize: 13, fontFamily: FONTS.medium, color: COLORS.textMuted },

  orderCard: {
    backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg,
    marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden",
  },
  orderCardActive: { borderColor: "#FFD5AD" },
  orderAccent: {
    position: "absolute", top: 17, bottom: 17, left: 0, width: 3, borderRadius: 2, backgroundColor: COLORS.primary,
  },
  orderTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  orderRef: { flex: 1, fontSize: 14, fontFamily: FONTS.bold, color: COLORS.black, marginRight: SPACING.sm },
  statusPill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    maxWidth: "60%", paddingHorizontal: 9, paddingVertical: 5, borderRadius: RADIUS.pill,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { flexShrink: 1, fontSize: 11, fontFamily: FONTS.semibold, color: COLORS.black },
  orderItems: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginBottom: SPACING.sm },
  orderBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  orderDate: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textMuted, flex: 1, marginRight: SPACING.sm },
  orderTotal: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },

  /* ── Total ── */
  totalBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    backgroundColor: COLORS.white, borderRadius: RADIUS.xl,
    padding: SPACING.lg, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  totalLabel: { fontSize: 13, color: COLORS.textMuted },
  totalValue: { fontSize: 22, fontFamily: FONTS.bold, color: COLORS.black },

  /* ── Qty controls ── */
  qtyRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  qtyBtn: {
    width: 34, height: 34, borderRadius: 11,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white,
    alignItems: "center", justifyContent: "center",
  },
  qtyBtnDanger: {
    width: 34, height: 34, borderRadius: 11,
    borderWidth: 1, borderColor: COLORS.errorBg, backgroundColor: COLORS.white,
    alignItems: "center", justifyContent: "center",
  },
  qtyVal: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.black, minWidth: 20, textAlign: "center" },

  /* ── Bottom Actions ── */
  bottomActions: { marginTop: SPACING.md, gap: 8 },
  checkoutBtn: {
    minHeight: 52, padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary,
    justifyContent: "center", alignItems: "center",
  },
  checkoutBtnText: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center" },
  whatsappBtn: {
    minHeight: 50, padding: SPACING.md, borderRadius: RADIUS.lg, backgroundColor: COLORS.white,
    borderColor: "#C7E7D6", borderWidth: 1,
    flexDirection: "row", justifyContent: "center", alignItems: "center", gap: SPACING.sm,
  },
  whatsappBtnText: { flexShrink: 1, fontSize: 15, fontFamily: FONTS.semibold, color: "#167347", textAlign: "center" },
});
