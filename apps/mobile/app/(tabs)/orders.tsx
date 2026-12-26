import { GlassPressable, GlassFace } from "@/components/ui/Glass";
import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  useWindowDimensions,
  Pressable,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Search, Package, Truck } from "lucide-react-native";
import { activeStages } from "@/lib/orderProgress";
import { OrderOverview } from "@/components/orders/OrderOverview";
import { OrderTicket } from "@/components/orders/OrderTicket";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { getOrdersByUser, getOrders, syncPendingOrders } from "@/db/index";
import type { LocalOrder } from "@/db/index";
import { useAuthStore } from "@/store/auth";
import { OrderCardSkeleton } from "@/components/ui/SkeletonLoader";
import { ErrorState } from "@/components/ui/ErrorState";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { ShoppingPrompt, TabWash } from "@/components/home/TabCanvas";
import { useDockInset } from "@/components/ui/dockMetrics";
import { FadeIn } from "@/components/animations/FadeIn";
import { ActiveOrderCard } from "@/components/orders/ActiveOrderCard";

type TabId = "orders" | "tracking";

const HISTORY_STATUSES = ["delivered", "cancelled"];

type OrderFilter = "all" | "active" | "history";

export default function OrdersScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <OrdersScreenContent key={owner ?? "guest"} />;
}

function OrdersScreenContent() {
  const { t, locale } = useI18n();
  const dockInset = useDockInset();
  const { width, height, fontScale } = useWindowDimensions();
  const short = height < 690;
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>("orders");

  const [selectedTrack, selectTrack] = useState<string>();
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  // A failed read must not look like "you have no orders" — see ErrorState.
  const [loadError, setLoadError] = useState<any>(null);

  const authUser = useAuthStore((s) => s.user);

  const loadOrders = useCallback(async () => {
    try {
      const data = authUser?.id ? await getOrdersByUser(authUser.id) : [];
      const sorted = [...data].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
      setOrders(sorted);
      setLoadError(null);
      const owner = authUser?.id;
      if (owner && data.some((o) => !o.synced && !o.sync_issue && o.status !== "cancelled")) {
        // The repository also triggers this flight. Single-flight avoids
        // another submit; refresh the local state when reconciliation finishes.
        void syncPendingOrders(owner)
          .then(async () => {
            if (useAuthStore.getState().user?.id !== owner) return;
            const latest = await getOrders();
            if (useAuthStore.getState().user?.id === owner) {
              // A cache-write failure must not erase a previously readable
              // remote order. Prefer reconciled rows by server/local id or ref.
              setOrders((prev) => {
                const combined = [
                  ...latest,
                  ...prev.filter(
                    (o) =>
                      !latest.some(
                        (r) => r.id === o.id || r.local_id === o.id || r.reference === o.reference,
                      ),
                  ),
                ];
                return combined.sort(
                  (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
                );
              });
            }
          })
          .catch(() => {});
      }
    } catch (e) {
      console.warn("[orders] load failed", e);
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, [authUser?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadOrders();
    }, [loadOrders]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadOrders();
    setRefreshing(false);
  }, [loadOrders]);

  const activeOrders = orders.filter((o) => activeStages.includes(o.status));
  const trackingOrders = activeOrders
    .filter((o) => o.synced)
    .sort((a, b) => Number(b.id === selectedTrack) - Number(a.id === selectedTrack));
  const historyOrders = orders.filter((o) => HISTORY_STATUSES.includes(o.status));
  const deliveredCount = historyOrders.filter((o) => o.status === "delivered").length;
  const visibleOrders =
    orderFilter === "all" ? orders : orderFilter === "active" ? activeOrders : historyOrders;

  const l = (en: string, so: string) => (locale === "en" ? en : so);

  const signIn = () => router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
  const empty = !loading && (activeTab === "orders" ? !orders.length : !trackingOrders.length);
  const scrollContent = [
    styles.scrollContent,
    empty && styles.emptyContent,
    { paddingBottom: dockInset + 16 },
  ];
  const tabs: { id: TabId; label: string }[] = [
    { id: "orders", label: l("Orders", "Dalabyo") },
    { id: "tracking", label: l("Tracking", "La soco") },
  ];

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <TabWash />
        <View style={styles.toolbar}>
          {/* ── Header ── */}
          <View style={[styles.header, short && { paddingTop: 3, paddingBottom: 6 }]}>
            <Text style={styles.headerTitle} accessibilityRole="header">
              {l("My Orders", "Dalabyadayda")}
            </Text>
            <GlassPressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.findOrder, pressed && styles.cardPressed]}
              onPress={() => router.push("/orders/tracking")}
            >
              <Search color={COLORS.black} size={17} />
              <Text style={styles.findText}>{l("Find", "Raadi")}</Text>
            </GlassPressable>
          </View>

          {/* ── Tab Bar ── */}
          <View style={[styles.tabBar, short && { marginBottom: 7 }]}>
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              const Icon = tab.id === "orders" ? Package : Truck;
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  style={[styles.tab, isActive && styles.tabActive]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    selectTrack(undefined);
                    setActiveTab(tab.id);
                  }}
                >
                  {isActive && <GlassFace tone="clear" radius={RADIUS.pill} />}
                  <Icon size={17} color={isActive ? COLORS.primaryDark : COLORS.textSecondary} />
                  <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{tab.label}</Text>
                </Pressable>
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
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={COLORS.primary}
                  colors={[COLORS.primary]}
                />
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
                    "Dalabyadaada weli waxay ku jiraan taleefanka — waa xiriirka, ma aha akoonkaaga.",
                  )}
                  onRetry={loadOrders}
                />
              ) : !authUser ? (
                <ShoppingPrompt
                  onAction={signIn}
                  actionLabel={l("Sign in", "Soo gal")}
                  image={require("../../assets/hargeisa/screens-empty_orders.webp")}
                  title={t("orders.signInTitle")}
                  subtitle={t("orders.signInSub")}
                />
              ) : orders.length === 0 ? (
                <ShoppingPrompt
                  image={require("../../assets/hargeisa/screens-empty_orders.webp")}
                  title={l("No orders yet", "Weli dalab ma jiro")}
                  subtitle={l(
                    "Your first order will appear here.",
                    "Dalabkaaga koowaad halkan ayuu ka muuqan doonaa.",
                  )}
                  actionLabel={t("cart.startShopping")}
                  onAction={() => router.push("/(tabs)/markets")}
                />
              ) : (
                <>
                  <OrderOverview orders={orders} open={trackingOrders} delivered={deliveredCount} />
                  <View style={[styles.filterRow, short && { marginVertical: 5 }]}>
                    {(
                      [
                        ["all", l("All", "Dhammaan"), orders.length],
                        ["active", l("Active", "Socda"), activeOrders.length],
                        ["history", l("History", "Hore"), historyOrders.length],
                      ] as const
                    ).map(([id, label, count]) => {
                      const selected = orderFilter === id;
                      return (
                        <Pressable
                          key={id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={[styles.filter, selected && styles.selected]}
                          onPress={() => {
                            Haptics.selectionAsync();
                            setOrderFilter(id);
                          }}
                        >
                          <Text style={[styles.filterText, selected && styles.chosen]}>{label}</Text>
                          {width >= 365 && fontScale < 1.13 && count < 100 && (
                            <View
                              style={[styles.badge, selected && { backgroundColor: COLORS.softOrange }]}
                            >
                              <Text style={[styles.count, selected && styles.chosen]}>{count}</Text>
                            </View>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                  {visibleOrders.length === 0 ? (
                    <View style={styles.filterEmpty}>
                      <Text style={styles.emptyLabel}>
                        {orderFilter === "history"
                          ? l("No past orders", "Ma jiraan dalabyo hore")
                          : l("No active orders", "Ma jiraan dalabyo socda")}
                      </Text>
                      <GlassPressable style={styles.reset} onPress={() => setOrderFilter("all")}>
                        <Text style={styles.filterText}>
                          {l("Show all orders", "Eeg dhammaan dalabyada")}
                        </Text>
                      </GlassPressable>
                    </View>
                  ) : (
                    visibleOrders.map((order) => (
                      <OrderTicket
                        key={order.id}
                        order={order}
                        onTrack={() => {
                          Haptics.selectionAsync();
                          selectTrack(order.id);
                          setActiveTab("tracking");
                        }}
                      />
                    ))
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
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={COLORS.primary}
                  colors={[COLORS.primary]}
                />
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
                    "Ma aanu akhrin karin dalabyadaada, sidaas darteed wax socda lama tusi karo.",
                  )}
                  onRetry={loadOrders}
                />
              ) : !authUser ? (
                <ShoppingPrompt
                  onAction={signIn}
                  actionLabel={l("Sign in", "Soo gal")}
                  image={require("../../assets/hargeisa/screens-tracking.webp")}
                  title={l("Sign in to track deliveries", "Soo gal si aad ula socoto rarka")}
                  subtitle={l(
                    "Follow your shipments from purchase to delivery.",
                    "La soco halka uu marayo dalabkaagu.",
                  )}
                />
              ) : trackingOrders.length === 0 ? (
                <ShoppingPrompt
                  image={require("../../assets/hargeisa/screens-tracking.webp")}
                  title={l("Nothing in transit", "Wax socda ma jiro")}
                  subtitle={l(
                    "Track active orders here as they ship.",
                    "Dalabyada socda halkan kala soco.",
                  )}
                  actionLabel={l("View orders", "Eeg dalabyada")}
                  onAction={() => setActiveTab("orders")}
                />
              ) : (
                trackingOrders.map((order, i) => <ActiveOrderCard key={order.id} order={order} index={i} />)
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
  findOrder: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  findText: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.black },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 10,
    paddingBottom: SPACING.md,
  },
  headerTitle: {
    flex: 1,
    fontSize: 26,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    letterSpacing: -0.6,
  },

  tabBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 32,
    backgroundColor: "#F4E5D6",
    marginBottom: 14,
  },
  tab: {
    minHeight: 44,
    flex: 1,
    borderRadius: 32,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 7,
  },
  tabActive: {
    backgroundColor: COLORS.white,
    shadowColor: "#692F00",
    shadowOpacity: 0.13,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  tabText: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
  },
  tabTextActive: { fontFamily: FONTS.bold, color: COLORS.primaryDark },
  scroll: { flex: 1 },
  scrollContent: { alignSelf: "center", width: "100%", maxWidth: 760, paddingHorizontal: SPACING.lg },
  emptyContent: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 0 },
  cardPressed: { opacity: 0.88 },
  filterRow: {
    flexDirection: "row",
    marginVertical: 12,
    alignItems: "stretch",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filter: {
    minHeight: 44,
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 1,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 5,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  selected: { borderBottomColor: COLORS.primary },
  filterText: {
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
    fontSize: 13,
    flexShrink: 1,
    textAlign: "center",
  },
  chosen: { fontFamily: FONTS.bold, color: COLORS.primaryDark },
  badge: {
    paddingHorizontal: 5,
    minWidth: 19,
    height: 19,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLORS.gray100,
  },
  count: { fontFamily: FONTS.semibold, color: COLORS.textSecondary, fontSize: 11 },
  filterEmpty: { paddingVertical: 20, alignItems: "center", gap: 14 },
  emptyLabel: { fontFamily: FONTS.medium, color: COLORS.textSecondary, fontSize: 14 },
  reset: { paddingHorizontal: 16, borderRadius: RADIUS.pill, justifyContent: "center" },
});
