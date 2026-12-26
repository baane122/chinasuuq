import { GlassPressable } from "@/components/ui/Glass";
import { orderLabel, paymentLabel } from "@/lib/orderProgress";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";
import { ChevronRight, Ship, Plane } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getOrdersByUser, type LocalOrder } from "@/db/index";
import { ErrorState } from "@/components/ui/ErrorState";

const EMPTY_ORDERS_IMG = require("../../assets/icons/orders.webp");

const STATUS_COLORS: Record<string, string> = {
  pending: COLORS.warning,
  processing: COLORS.info,
  shipped: COLORS.info,
  "in transit": COLORS.info,
  delivered: COLORS.success,
  cancelled: COLORS.error,
};

export default function OrderHistoryScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <OrderHistoryContent key={owner ?? "guest"} />;
}

function OrderHistoryContent() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<any>(null);
  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    if (!user?.id) { setOrders([]); setLoading(false); setRefreshing(false); return; }
    try {
      const list = await getOrdersByUser(user.id);
      setOrders(list);
      setLoadError(null);
    } catch (e) {
      // A failed read used to leave this screen showing "No orders yet" with
      // the same illustration as a genuinely empty history — a customer with
      // paid orders concluded they had lost them.
      console.warn("[profile:order-history] orders read failed", e);
      setLoadError(e);
    }
    setLoading(false);
    setRefreshing(false);
  };

  useFocusEffect(useCallback(() => { void load(); }, [user?.id]));

  const fmtDate = (iso?: string) => {
    if (!iso) return "";
    try { return new Date(iso).toLocaleDateString(); } catch { return ""; }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <ScreenHeader>{t("orders.historyTitle")}</ScreenHeader>

      {loading ? (
        <View style={styles.centerLoading}><ActivityIndicator color={COLORS.primary} /></View>
      ) : !user?.id ? (
        /* A signed-out visitor has orders on their account, but this screen
           showed "No orders yet" — the same illustration as a genuinely empty
           history. They concluded the app had lost them. */
        <View style={styles.empty}>
          <Image source={EMPTY_ORDERS_IMG} style={styles.emptyImg} contentFit="contain" transition={150} />
          <Text style={styles.emptyTitle}>{t("orders.signInTitle")}</Text>
          <Text style={styles.emptySub}>{t("orders.signInSub")}</Text>
          <GlassPressable tone="primary"
            style={styles.shopBtn}
            accessibilityRole="button"
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: "/(auth)/login", params: { resume: "1" } }); }}
          >
            <Text style={styles.shopBtnText}>{t("wishlist.signIn")}</Text>
          </GlassPressable>
        </View>
      ) : loadError && orders.length === 0 ? (
        <ErrorState
          error={loadError}
          title={t("orders.loadFailed")}
          body={t("orders.loadFailedBody")}
          onRetry={() => load()}
        />
      ) : orders.length === 0 ? (
        <View style={styles.empty}>
          <Image source={EMPTY_ORDERS_IMG} style={styles.emptyImg} contentFit="contain" transition={150} />
          <Text style={styles.emptyTitle}>{t("orders.emptyTitle")}</Text>
          <Text style={styles.emptySub}>{t("orders.emptySub")}</Text>
          <GlassPressable tone="primary" style={styles.shopBtn} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.replace("/(tabs)/home"); }}>
            <Text style={styles.shopBtnText}>{t("orders.startShopping")}</Text>
          </GlassPressable>
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          data={orders}
          keyExtractor={(o) => o.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={COLORS.primary} />}
          ListHeaderComponent={
            <Text style={styles.count}>
              {orders.length} {orders.length === 1 ? t("orders.countOne") : t("orders.countMany")}
            </Text>
          }
          renderItem={({ item }) => {
            const statusColor = STATUS_COLORS[item.status?.toLowerCase()] || COLORS.textSecondary;
            const status = orderLabel(item, locale === "so");
            const IsSea = item.shipping_method === "sea";
            return (
              <Pressable
                style={styles.orderCard}
                onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push({ pathname: "/orders/[id]", params: { id: item.id } } as any); }}
                android_ripple={{ color: COLORS.gray100 }}
                accessibilityRole="button"
                accessibilityLabel={`${item.reference} — ${status}`}
              >
                <View style={styles.orderTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderRef}>{item.reference}</Text>
                    <Text style={styles.orderDate}>{fmtDate(item.created_at)}</Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: statusColor + "1A" }]}>
                    <Text style={[styles.statusText, { color: statusColor }]}>{status}</Text>
                  </View>
                </View>
                <View style={styles.orderMid}>
                  <View style={styles.shipMethod}>
                    {IsSea ? <Ship size={14} color={COLORS.primary} /> : <Plane size={14} color={COLORS.primary} />}
                    <Text style={styles.shipText}>
                      {IsSea ? t("orders.seaFreight") : t("orders.airFreight")}
                    </Text>
                  </View>
                  {item.city ? <Text style={styles.orderCity}>→ {item.city}</Text> : null}
                </View>
                <View style={styles.orderBottom}>
                  <Text style={styles.orderTotal}>${(item.total_usd ?? 0).toFixed(2)}</Text>
                  <Text style={styles.paymentStatus}>{paymentLabel(item.payment_status, locale === "so")}</Text>
                  <ChevronRight size={18} color={COLORS.gray400} />
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg, paddingBottom: SPACING.xxl },
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  centerLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  count: { fontSize: 13, fontFamily: FONTS.medium, color: COLORS.textSecondary, marginBottom: SPACING.sm },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xxxl },
  emptyImg: { width: 200, height: 200, marginBottom: SPACING.lg },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 4 },
  emptySub: { fontSize: 14, fontFamily: FONTS.regular, color: COLORS.textSecondary, textAlign: "center" },
  shopBtn: { marginTop: SPACING.lg, backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md, borderRadius: RADIUS.pill },
  shopBtnText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.semibold },
  orderCard: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, padding: SPACING.lg, marginBottom: SPACING.md },
  orderTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  orderRef: { fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
  orderDate: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginTop: 2 },
  statusBadge: { maxWidth: "55%", paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  statusText: { fontSize: 12, fontFamily: FONTS.semibold, textTransform: "capitalize" },
  orderMid: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, marginTop: SPACING.md },
  shipMethod: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: COLORS.gray50, paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill },
  shipText: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.primary },
  orderCity: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary },
  orderBottom: { flexDirection: "row", alignItems: "center", gap: SPACING.sm, marginTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.md },
  orderTotal: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, flex: 1 },
  paymentStatus: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary, textTransform: "capitalize" },
});
