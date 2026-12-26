import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { OrderTicket } from "@/components/orders/OrderTicket";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, FlatList, ActivityIndicator, RefreshControl } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";

import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getOrdersByUser, type LocalOrder } from "@/db/index";
import { ErrorState } from "@/components/ui/ErrorState";

const EMPTY_ORDERS_IMG = require("../../assets/icons/orders.webp");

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
            <ProfileIntro art="order" title={orders.length + " " + (orders.length === 1 ? t("orders.countOne") : t("orders.countMany"))}
              detail={locale === "so" ? "Eeg faahfaahinta dalab kasta ama la soco rarka." : "Open a receipt or track a shipment."}/>
          }
          renderItem={({item}) => <OrderTicket order={item} onTrack={()=> router.push({ pathname:"/orders/tracking",params:{id:item.id} })}/>}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  list: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg, paddingBottom: SPACING.xxl },
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  centerLoading: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.xxxl },
  emptyImg: { width: 200, height: 200, marginBottom: SPACING.lg },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 4 },
  emptySub: { fontSize: 14, fontFamily: FONTS.regular, color: COLORS.textSecondary, textAlign: "center" },
  shopBtn: { marginTop: SPACING.lg, backgroundColor: COLORS.primary, paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.md, borderRadius: RADIUS.pill },
  shopBtnText: { color: COLORS.black, fontSize: 15, fontFamily: FONTS.semibold },
});
