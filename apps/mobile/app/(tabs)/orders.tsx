import { GlassPressable, GlassFace } from "@/components/ui/Glass";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Pressable,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Search, Package, Truck } from "lucide-react-native";
import { orderLabel, paidOrderTotal } from "@/lib/orderProgress";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { getOrdersByUser, getOrders, syncPendingOrders } from "@/db/index";
import type { LocalOrder } from "@/db/index";
import { useAuthStore } from "@/store/auth";
import { OrderCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorState } from "@/components/ui/ErrorState";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { formatUSD } from "@/lib/utils";
import { ShoppingPrompt, TabWash } from "@/components/home/TabCanvas";
import { useDockInset } from "@/components/ui/dockMetrics";
import { FadeIn } from "@/components/animations/FadeIn";
import { ActiveOrderCard } from "@/components/orders/ActiveOrderCard";

type TabId = "orders" | "tracking";

const ACTIVE_STATUSES = [
  "pending", "confirmed", "purchasing", "purchased",
  "in_transit_china", "warehouse", "inspection", "consolidated",
  "shipped", "in_transit", "arrived_somalia", "customs",
  "ready_for_pickup", "out_for_delivery",
];
const HISTORY_STATUSES = ["delivered", "cancelled"];

// Status pill metadata for every order status (brand-tinted)
const STATUS_META: Record<string, { color: string; bg: string }> = {
  pending: { color: COLORS.warning, bg: COLORS.warningBg },
  confirmed: { color: COLORS.info, bg: COLORS.infoBg },
  purchasing: { color: COLORS.primary, bg: COLORS.primaryBg },
  purchased: { color: COLORS.primary, bg: COLORS.primaryBg },
  in_transit_china: { color: COLORS.info, bg: COLORS.infoBg },
  warehouse: { color: COLORS.gray600, bg: COLORS.gray100 },
  inspection: { color: COLORS.warning, bg: COLORS.warningBg },
  consolidated: { color: COLORS.primary, bg: COLORS.primaryBg },
  shipped: { color: COLORS.info, bg: COLORS.infoBg },
  in_transit: { color: COLORS.info, bg: COLORS.infoBg },
  arrived_somalia: { color: COLORS.success, bg: COLORS.successBg },
  customs: { color: COLORS.warning, bg: COLORS.warningBg },
  ready_for_pickup: { color: COLORS.success, bg: COLORS.successBg },
  out_for_delivery: { color: COLORS.primary, bg: COLORS.primaryBg },
  delivered: { color: COLORS.success, bg: COLORS.successBg },
  cancelled: { color: COLORS.error, bg: COLORS.errorBg },
};

type OrderFilter = "all" | "active" | "history";

export default function OrdersScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <OrdersScreenContent key={owner ?? "guest"} />;
}

function OrdersScreenContent() {
  const { t, locale } = useI18n();
  const dockInset = useDockInset();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>("orders");

  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  // A failed read must not look like "you have no orders" — see ErrorState.
  const [loadError, setLoadError] = useState<any>(null);

  const authUser = useAuthStore((s) => s.user);

  const loadOrders = useCallback(async () => {
    try {
      const data = authUser?.id
        ? await getOrdersByUser(authUser.id)
        : [];
      const sorted = [...data].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setOrders(sorted);
      setLoadError(null);
      const owner = authUser?.id;
      if (owner && data.some(o => !o.synced && !o.sync_issue && o.status !== "cancelled")) {
        // The repository also triggers this flight. Single-flight avoids
        // another submit; refresh the local state when reconciliation finishes.
        void syncPendingOrders(owner).then(async () => {
          if (useAuthStore.getState().user?.id !== owner) return;
          const latest = await getOrders();
          if (useAuthStore.getState().user?.id === owner) {
            // A cache-write failure must not erase a previously readable
            // remote order. Prefer reconciled rows by server/local id or ref.
            setOrders(prev => {
              const combined = [...latest, ...prev.filter(o => !latest.some(r =>
                r.id === o.id || r.local_id === o.id || r.reference === o.reference))];
              return combined.sort((a,b) => new Date(b.created_at).getTime()-new Date(a.created_at).getTime());
            });
          }
        }).catch(() => {});
      }
    } catch (e) {
      console.warn("[orders] load failed", e);
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, [authUser?.id]);

  useFocusEffect(useCallback(() => { void loadOrders(); }, [loadOrders]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadOrders();
    setRefreshing(false);
  }, [loadOrders]);

  const activeOrders = orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const trackingOrders = activeOrders.filter(o => o.synced);
  const historyOrders = orders.filter((o) => HISTORY_STATUSES.includes(o.status));
  const deliveredCount = historyOrders.filter((o) => o.status === "delivered").length;
  const totalSpent = paidOrderTotal(orders);
  const visibleOrders =
    orderFilter === "all" ? orders : orderFilter === "active" ? activeOrders : historyOrders;

  const l = (en: string, so: string) => (locale === "en" ? en : so);

  const signIn = () => router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
  const empty = !loading && (activeTab === "orders" ? !orders.length : !trackingOrders.length);
  const scrollContent = [styles.scrollContent, empty && styles.emptyContent, { paddingBottom: dockInset + 16 }];
  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: "orders", label: l("Orders", "Dalabka"), count: orders.length || undefined },
    { id: "tracking", label: l("Tracking", "Raadinta"), count: trackingOrders.length || undefined },
  ];

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <TabWash />
        <View style={styles.toolbar}>
          {/* ── Header ── */}
          <View style={styles.header}>
            <Text style={styles.headerTitle} accessibilityRole="header">{l("My Orders", "Dalabkayga")}</Text>
            <GlassPressable accessibilityRole="button" style={({pressed}) => [styles.findOrder, pressed && styles.cardPressed]}
              onPress={() => router.push("/orders/tracking")}>
              <Search color={COLORS.black} size={17} />
              <Text style={styles.findText}>{l("Track", "Raadi")}</Text>
            </GlassPressable>
          </View>

          {/* ── Tab Bar ── */}
          <View style={styles.tabBar}>
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const Icon = tab.id === "orders" ? Package : Truck;
              return (
                <TouchableOpacity
                  key={tab.id}
                  accessibilityRole="tab"
                  aria-selected={isActive}
                  style={[styles.tab, isActive && styles.tabActive]}
                  activeOpacity={0.7}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setActiveTab(tab.id);
                  }}
                >
                  {isActive && <GlassFace tone="primary" radius={RADIUS.md} />}
                  <Icon size={17} color={isActive ? COLORS.black : COLORS.textSecondary} />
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
        </View>
        <FadeIn key={activeTab} duration={210} fromY={6} style={{ flex: 1 }}>

        {activeTab === "orders" && (
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={scrollContent}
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
            ) : !authUser ? (
              <ShoppingPrompt onAction={signIn} actionLabel={l("Sign in", "Soo gal")} image={require("../../assets/hargeisa/screens-empty_orders.webp")} title={t("orders.signInTitle")} subtitle={t("orders.signInSub")} />
            ) : orders.length === 0 ? (
              <ShoppingPrompt image={require("../../assets/hargeisa/screens-empty_orders.webp")} title={l("No orders yet", "Weli dalab ma jiro")}
                subtitle={l("Your first order will appear here.", "Dalabkaaga koowaad halkan ayuu ka muuqan doonaa.")}
                actionLabel={t("cart.startShopping")} onAction={() => router.push("/(tabs)/markets")} />
            ) : (
              <>
                {/* Stats strip */}
                <View style={styles.statsRow}>
                  <View style={[styles.statTile, { backgroundColor: COLORS.primaryBg }]}>
                    <Text style={[styles.statValue, { color: COLORS.primary }]}>{activeOrders.length}</Text>
                    <Text style={styles.statLabel}>{l("In Progress", "Socda")}</Text>
                  </View>
                  <View style={[styles.statTile, { backgroundColor: COLORS.successBg }]}>
                    <Text style={[styles.statValue, { color: COLORS.success }]}>{deliveredCount}</Text>
                    <Text style={styles.statLabel}>{l("Delivered", "La gaarsiisay")}</Text>
                  </View>
                  <View style={[styles.statTile, styles.statTileDark]}>
                    <Text style={[styles.statValue, styles.statValueLight]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatUSD(totalSpent)}
                    </Text>
                    <Text style={[styles.statLabel, styles.statLabelLight]}>{l("Total Spent", "Wadarta")}</Text>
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
                            <Text style={[styles.statusText, { color: meta.color }]}>{orderLabel(order, locale === "so")}</Text>
                          </View>
                        </View>
                        <Text style={styles.orderItems} numberOfLines={1}>
                          {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join("  ·  ")}
                        </Text>
                        <View style={styles.orderBottom}>
                          <Text style={styles.orderDate}>
                            {date} · {order.shipping_method === "air" ? `${l("Air", "Hawada")}` : `${l("Sea", "Badda")}`} · {itemCount}{" "}
                            {l("items", "alab")}
                          </Text>
                          <Text style={styles.orderTotal}>{!order.synced ? l("Est. ", "Qiyaas ") : ""}${order.total_usd.toFixed(2)}</Text>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </>
            )}
          </ScrollView>
        )}

        {activeTab === "tracking" && (
          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={scrollContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
            }
          >
            {loading ? (
              <>
                <OrderCardSkeleton />
                <OrderCardSkeleton />
              </>
            ) : loadError && trackingOrders.length === 0 ? (
              <ErrorState
                error={loadError}
                body={l(
                  "We could not read your orders, so nothing in transit can be listed right now.",
                  "Ma aanu akhrin karin dalabyadaada, sidaas darteed wax socda lama tusi karo."
                )}
                onRetry={loadOrders}
              />
            ) : !authUser ? (
              <ShoppingPrompt onAction={signIn} actionLabel={l("Sign in", "Soo gal")} image={require("../../assets/hargeisa/screens-tracking.webp")} title={l("Sign in to track deliveries", "Soo gal si aad ula socoto rarka")}
                subtitle={l("Follow your shipments from purchase to delivery.", "La soco halka uu marayo dalabkaagu.")} />
            ) : trackingOrders.length === 0 ? (
              <ShoppingPrompt image={require("../../assets/hargeisa/screens-tracking.webp")} title={l("Nothing in transit", "Wax socda ma jiro")}
                subtitle={l("Track active orders here as they ship.", "Dalabyada socda halkan kala soco.")}
                actionLabel={l("View orders", "Eeg dalabyada")} onAction={() => setActiveTab("orders")} />
            ) : (
              trackingOrders.map((order, i) => (
                <ActiveOrderCard key={order.id} order={order} index={i} />
              ))
            )}
          </ScrollView>
        )}

        </FadeIn>
      </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },

  toolbar: { width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: SPACING.lg },
  /* ── Header ── */
  findOrder: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14,
    backgroundColor: COLORS.white, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border },
  findText: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.black },
  header: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingTop: 10,
    paddingBottom: SPACING.md,
  },
  headerTitle: {
    flex: 1,
    fontSize: 28,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    letterSpacing: -0.6,
  },

  /* ── Tab Bar ── */
  tabBar: {
    flexDirection: "row",
    borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: "#FFFFFFC9",
    borderRadius: RADIUS.lg,
    padding: 3,
    marginBottom: SPACING.lg,
  },
  tab: {
    minHeight: 46,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
  },
  tabActive: {
    backgroundColor: COLORS.primary,
    shadowColor: COLORS.black,
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  tabText: { flexShrink: 1, textAlign: "center", fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  tabTextActive: { color: COLORS.black, fontFamily: FONTS.bold },
  tabBadge: {
    minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: COLORS.gray200,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 5,
  },
  tabBadgeActive: { backgroundColor: COLORS.primaryBg },
  tabBadgeText: { fontSize: 10, fontFamily: FONTS.bold, color: COLORS.gray500 },
  tabBadgeTextActive: { color: COLORS.primaryDark },

  /* ── Scroll ── */
  scroll: { flex: 1 },
  scrollContent: { alignSelf: "center", width: "100%", maxWidth: 760, paddingHorizontal: SPACING.lg },
  emptyContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 0 },

  cardPressed: { opacity: 0.88 },

  /* ── Orders: stats + filters + brand cards ── */
  statsRow: { flexDirection: "row", gap: SPACING.sm, marginBottom: SPACING.md },
  statTile: {
    flex: 1, borderRadius: RADIUS.lg, paddingVertical: SPACING.md, paddingHorizontal: SPACING.sm,
    alignItems: "center", justifyContent: "center",
  },
  statTileDark: { backgroundColor: COLORS.black },
  statValue: { fontSize: 18, fontFamily: FONTS.bold, marginBottom: 2 },
  statValueLight: { color: COLORS.white },
  statLabel: { fontSize: 10, fontFamily: FONTS.medium, color: COLORS.textSecondary, textAlign: "center" },
  statLabelLight: { color: "rgba(255,255,255,0.72)" },

  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm, marginBottom: SPACING.md },
  filterChip: {
    justifyContent: "center", minHeight: 44, paddingHorizontal: SPACING.md, paddingVertical: 10, borderRadius: RADIUS.pill,
    backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border,
  },
  filterChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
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
  orderCardActive: { borderColor: COLORS.primary, borderWidth: 1.5 },
  orderAccent: {
    position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: COLORS.primary,
  },
  orderTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  orderRef: { flex: 1, fontSize: 14, fontFamily: FONTS.bold, color: COLORS.black, marginRight: SPACING.sm },
  statusPill: {
    maxWidth: "58%",
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 9, paddingVertical: 4, borderRadius: RADIUS.pill,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { flexShrink: 1, fontSize: 11, fontFamily: FONTS.semibold },
  orderItems: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginBottom: SPACING.sm },
  orderBottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  orderDate: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.textMuted, flex: 1, marginRight: SPACING.sm },
  orderTotal: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },
});
