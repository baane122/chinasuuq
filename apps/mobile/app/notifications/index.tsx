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
import { Bell, AlertTriangle, Package, Truck, CheckCircle2, Sparkles, Receipt } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getNotifications, markAllNotificationsRead, isBackendOnline, type AppNotification } from "@/db/index";
import { EmptyState } from "@/components/EmptyState";

const EMPTY_NOTIF_IMG = require("../../assets/icons/notifications.webp");

type Notification = AppNotification;

const TYPE_ICONS: Record<string, any> = {
  order: Package,
  shipping: Truck,
  delivered: CheckCircle2,
  promo: Sparkles,
  payment: Receipt,
};

export default function NotificationsScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  // Same helper the sibling settings.tsx uses: new strings here are bilingual,
  // matching the rest of this screen.
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const user = useAuthStore((s) => s.user);

  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /**
   * "Nothing to show because the read failed" kept apart from "this account
   * has no notifications" — the shape wishlist.tsx already uses. The resilient
   * read in db/ never throws (it serves the device cache, then an empty list),
   * so an empty result alone cannot be trusted as an answer.
   */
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
      // No cached rows AND no reachable server is not the same statement as
      // "no notifications yet"; the server probe is cached for 60s so this
      // costs nothing extra on a pull to refresh.
      setLoadFailed(rows.length === 0 && !(await isBackendOnline()));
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
    if (!user?.id) return;
    Haptics.selectionAsync();
    // Say so when the write is refused, instead of moving dots the server
    // never cleared.
    const result = await markAllNotificationsRead(user.id);
    if (result.ok) {
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      return;
    }
    console.warn("Failed to mark notifications read", result.error);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    // The rows are marked read on the device by db/ even on this path, so the
    // customer needs to hear that the server — and therefore their other
    // devices — still shows them unread.
    Alert.alert(
      tt("Error", "Khalad"),
      result.error ||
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
    const target =
      item.type === "order" || item.type === "shipping" || item.type === "delivered" || item.type === "payment"
        ? "/profile/order-history"
        : null;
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
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
            {item.title}
          </Text>
          {item.body ? (
            <Text style={styles.message} numberOfLines={2}>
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
          router.push(target as any);
        }}
      >
        {content}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <ScreenHeader fallback="/(tabs)/home" action={items.some((i) => !i.read) ? (
          <TouchableOpacity onPress={markAllRead} style={styles.markBtn} hitSlop={8}>
            <Text style={styles.markBtnText}>
              {locale === "en" ? "Mark all read" : "Calaamadee dhamaan"}
            </Text>
          </TouchableOpacity>
        ) : undefined}>{locale === "so" ? "Ogeysiisyada" : "Notifications"}</ScreenHeader>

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
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerBtn: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: { letterSpacing: -0.35,
    flex: 1,
    fontSize: 18,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    textAlign: "center",
  },
  markBtn: { paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs },
  markBtnText: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    color: COLORS.primary,
  },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  guestWrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACING.lg },
  list: { padding: SPACING.md, paddingBottom: SPACING.xxxl },
  sep: { height: 1, backgroundColor: COLORS.border, marginHorizontal: SPACING.md },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACING.md,
    backgroundColor: COLORS.white,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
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
