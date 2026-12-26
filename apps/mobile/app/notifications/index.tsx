import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { GlassPressable } from "@/components/ui/Glass";
import { refreshUnreadBadge } from "@/lib/notificationPreferences";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Bell, AlertTriangle, Package, Truck, CheckCircle2, Sparkles, Receipt, Settings2, MessageCircle } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getNotifications, markAllNotificationsRead, type AppNotification } from "@/db/index";
import { EmptyState } from "@/components/EmptyState";

const EMPTY_NOTIF_IMG = require("../../assets/icons/notifications.webp");

type Notification = AppNotification;

const TYPE_ICONS: Record<string, any> = {
  order_update: Package,
  shipment: Truck,
  promotion: Sparkles,
  support: MessageCircle,
  order: Package,
  shipping: Truck,
  delivered: CheckCircle2,
  promo: Sparkles,
  payment: Receipt,
};

export default function NotificationsScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <Inbox key={owner ?? "guest"} />;
}

function Inbox() {
  const [marking, setMarking] = useState(false);
  const router = useRouter();
  const { locale } = useI18n();
  // Same helper the sibling settings.tsx uses: new strings here are bilingual,
  // matching the rest of this screen.
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const user = useAuthStore((s) => s.user);

  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Only a successful server read can confirm an empty inbox.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      if (!user?.id) {
        // Guest: show empty state
        setItems([]);
        return;
      }
      // Resilient read (Supabase first, device cache as fallback) in db/.
      const rows = await getNotifications(user.id, 50);
      setItems(rows);
      setLoadFailed(false);
    } catch (e) {
      console.warn("Failed to load notifications", e);
      setItems([]);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await load();
    setRefreshing(false);
  };

  const markAllRead = async () => {
    if (!user?.id || marking) return;
    setMarking(true);
    Haptics.selectionAsync();
    // Say so when the write is refused, instead of moving dots the server
    // never cleared.
    const result = await markAllNotificationsRead(user.id);
    setMarking(false);
    if (result.ok) {
      refreshUnreadBadge();
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      return;
    }
    console.warn("Failed to mark notifications read", result.error);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    Alert.alert(
      tt("Could not mark messages read", "Farriimaha lama calaamadin karin"),
      tt("Check your connection and try again.", "Hubi isku xirka internetka kadibna isku day mar kale.")
    );
  };

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const diff = (now.getTime() - d.getTime()) / 1000;
      if (diff < 60) return locale === "en" ? "Just now" : "Hadda";
      if (diff < 3600) return `${Math.floor(diff / 60)}m`;
      if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
      return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  };

  const renderItem = ({ item }: { item: Notification }) => {
    const Icon = TYPE_ICONS[item.type] || Bell;
    const unread = !item.read;
    const rowStyle = [styles.row, unread && styles.rowUnread];
    // Rows that can take the customer somewhere, and only those, are buttons.
    // Every row used to be a TouchableOpacity with no onPress: an unread card
    // that highlights on touch and then does nothing reads as a broken app.
    const target = ["order_update", "shipment", "order", "shipping", "delivered", "payment"].includes(item.type)
      ? "/profile/order-history"
      : item.type === "support" ? "/support" : item.type === "promotion" ? "/(tabs)/home" : null;
    const content = (
      <>
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: unread ? COLORS.primaryBg : COLORS.gray50 },
          ]}
        >
          <Icon size={18} color={unread ? COLORS.primary : COLORS.textMuted} />
        </View>
        <View style={styles.body}>
          <Text style={[styles.title, unread && styles.titleUnread]}>
            {item.title}
          </Text>
          {item.body ? (
            <Text style={styles.message}>
              {item.body}
            </Text>
          ) : null}
          <Text style={styles.time}>{formatDate(item.created_at)}</Text>
        </View>
        {unread ? <View style={styles.dot} /> : null}
      </>
    );
    if (!target) {
      return <View style={rowStyle}>{content}</View>;
    }
    return (
      <TouchableOpacity
        style={rowStyle}
        activeOpacity={0.85}
        accessibilityRole="button"
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          router.push(target);
        }}
      >
        {content}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/(tabs)/home" action={user ? (
        <GlassPressable accessibilityRole="button" accessibilityLabel={tt("Notification settings", "Dejinta ogeysiisyada")}
          onPress={() => router.push("/notifications/settings")} style={styles.headerBtn}>
          <Settings2 color={COLORS.black} size={21} />
        </GlassPressable>
      ) : undefined}>{tt("Notifications", "Ogeysiisyada")}</ScreenHeader>

      {items.some((i) => !i.read) && (
        <View style={styles.toolbar}>
          <GlassPressable tone="peach" disabled={marking} onPress={markAllRead} style={styles.markBtn}
            accessibilityState={{ disabled: marking, busy: marking }} accessibilityLabel={tt("Mark all read", "Calaamadee dhammaan")}>
            {marking ? <ActivityIndicator color={COLORS.primary} /> :
              <Text style={styles.markBtnText}>{tt("Mark all read", "Calaamadee dhammaan")}</Text>}
          </GlassPressable>
        </View>
      )}

      {!user ? (
        <View style={styles.guestWrap}>
          <EmptyState
            compact image={EMPTY_NOTIF_IMG}
            title={locale === "en" ? "Sign in to see notifications" : "Soo gal si aad u aragto ogeysiisyada"}
            subtitle={
              locale === "en"
                ? "Order updates, shipping alerts, and exclusive offers will appear here."
                : "Cusboonaysiinta dalabka, digniintada rarka, iyo dalabyada gaarka ah halkan ayay ka muuqan doonaan."
            }
            actionLabel={locale === "en" ? "Sign In" : "Gal"}
            onAction={() => router.push({ pathname: "/(auth)/login", params: { resume: "1" } })}
          />
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.primary} />
        </View>
      ) : loadFailed ? (
        // A failed read gets its own message and a retry — never the "we'll
        // let you know when your order ships" illustration, which promised a
        // healthy account that had simply not been reachable.
        <EmptyState
          icon={<AlertTriangle size={40} color={COLORS.error} />}
          title={tt("Couldn't load your notifications", "Ogeysiisyada lama soo dejin karin")}
          subtitle={tt(
            "Check your connection and try again.",
            "Hubi isku xirka internetka kadibna isku day mar kale."
          )}
          actionLabel={tt("Try again", "Isku day mar kale")}
          onAction={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            load();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          compact image={EMPTY_NOTIF_IMG}
          title={locale === "en" ? "No notifications yet" : "Weli ogeysiis ma jiro"}
          subtitle={
            locale === "en"
              ? "We'll let you know when your order ships, arrives, or needs attention."
              : "Waan ku ogeysiin doonnaa marka dalabkaagu rikooray, gaadho, ama u baahdo feejignaan."
          }
        />
      ) : (
        <FlatList
          ListHeaderComponent={<ProfileIntro compact art="notifications"
            title={tt("Your inbox", "Farriimahaaga")}
            detail={items.some(item=>!item.read) ? tt("Unread","Aan la akhrin") + " · " + items.filter(item=>!item.read).length : tt("All messages read","Dhammaan waa la akhriyay")} />}
          data={items}
          keyExtractor={(it) => it.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={COLORS.primary}
              colors={[COLORS.primary]}
            />
          }
          ItemSeparatorComponent={() => <View style={styles.sep} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  headerBtn: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  toolbar: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: SPACING.lg, paddingTop: SPACING.md },
  markBtn: { borderRadius: RADIUS.pill, alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: SPACING.lg },
  markBtnText: { fontSize: 14, fontFamily: FONTS.semibold, color: "#A23A08" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  guestWrap: { width: "100%", maxWidth: 620, alignSelf: "center", flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.lg },
  list: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.md, paddingBottom: SPACING.xxxl },
  sep: { height: 1, backgroundColor: COLORS.border, marginHorizontal: SPACING.md },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.md,
    backgroundColor: COLORS.white,
    padding: SPACING.md,
    borderRadius: 22,
    marginVertical: SPACING.xs,
    marginHorizontal: SPACING.xs,
  },
  rowUnread: { backgroundColor: COLORS.softOrange + "55" },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1 },
  title: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
  },
  titleUnread: { color: COLORS.black, fontFamily: FONTS.bold },
  message: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  time: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 4,
    fontFamily: FONTS.medium,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
    marginTop: 8,
  },
});
