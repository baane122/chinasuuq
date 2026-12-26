import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Switch,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { notificationDefaults as defaults, notificationKey, parseNotificationSettings, refreshUnreadBadge, type NotificationSettings as NotifSettings } from "@/lib/notificationPreferences";
import {
  Bell,
  Package,
  Truck,
  MessageCircle,
  Receipt,
  Sparkles,
  Clock,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getNotifications } from "@/db/index";

interface NotificationHistory {
  id: string;
  title: string;
  type: string;
  created_at: string;
}

const TYPE_ICONS: Record<string, typeof Bell> = {
  order_update: Package,
  shipment: Truck,
  promotion: Sparkles,
  support: MessageCircle,
  payment: Receipt,
};

export default function NotificationSettingsScreen() {
  const { locale } = useI18n();
  const owner = useAuthStore((s) => s.user?.id);
  const authReady = useAuthStore((s) => s.initialized);
  const so = locale === "so";
  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/notifications">{so ? "Dejinta ogeysiisyada" : "Notification settings"}</ScreenHeader>
      {!authReady ? <ActivityIndicator color={COLORS.primary} /> : !owner ? (
        <SignInPrompt title={so ? "Soo gal" : "Sign in to manage notifications"}
          detail={so ? "Dooro ogeysiisyada aad rabto in la tiriyo." : "Choose which messages count toward your unread badge."} />
      ) : <Preferences key={owner} userId={owner} />}
    </SafeAreaView>
  );
}

function Preferences({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const [busy, setBusy] = useState(true);
  const [settings, setSettings] = useState<NotifSettings>(defaults);
  const [history, setHistory] = useState<NotificationHistory[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(notificationKey(userId)).then((stored) => {
      if (active) setSettings(parseNotificationSettings(stored));
    }).catch((error) => console.warn("[notifications] could not read settings", error))
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [userId]);

  // Load notification history
  const loadHistory = React.useCallback(async () => {
    setHistoryFailed(false);
    try {
      // Resilient read in db/ — Supabase first, cached rows when offline.
      const rows = await getNotifications(userId);
      setHistory(
        rows.slice(0, 10).map((n) => ({ id: n.id, title: n.title, type: n.type, created_at: n.created_at }))
      );
    } catch {
      // A failed read is not an empty inbox — keep the two distinguishable.
      setHistory([]);
      setHistoryFailed(true);
    } finally {
      setLoadingHistory(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const onRefreshHistory = async () => {
    setRefreshingHistory(true);
    await loadHistory();
    setRefreshingHistory(false);
  };

  const toggle = async (key: keyof NotifSettings) => {
    if (busy) return;
    setBusy(true);
    const previous = settings;
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    try {
      await AsyncStorage.setItem(notificationKey(userId), JSON.stringify(next));
      refreshUnreadBadge();
    } catch (e) {
      // Roll the switch back. Left as it was, the screen would advertise a
      // preference the device refused to keep — and it silently reverted on
      // the next open, with the rejection itself going nowhere (an await with
      // no catch is an unhandled rejection on Hermes).
      setSettings(previous);
      console.warn("[notifications:settings] preference not saved", e);
      Alert.alert(
        tt("Error", "Khalad"),
        tt(
          "Could not save your preference. Please try again.",
          "Lama kaydin karin doorashadaada. Fadlan mar kale isku day."
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const formatHistoryDate = (iso: string) => {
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

  const items = [
    {
      key: "order_update" as const,
      icon: Package,
      title: locale === "en" ? "Order Updates" : "Cusbooneysiinta Dalabka",
      desc:
        locale === "en"
          ? "Status changes for your orders"
          : "Isbeddelka xaaladda dalabkaaga",
    },
    {
      key: "shipment" as const,
      icon: Truck,
      title: locale === "en" ? "Shipping Updates" : "Cusbooneysiinta Rarka",
      desc:
        locale === "en"
          ? "Tracking and delivery notifications"
          : "Raadraac iyo digniinta gaarsiinta",
    },
    {
      key: "promotion" as const,
      icon: Sparkles,
      title: locale === "en" ? "Promotions" : "Xayaysiisyada",
      desc:
        locale === "en"
          ? "Deals and special offers"
          : "Heshiisyada iyo dalabyada gaarka ah",
    },
    {
      key: "support" as const,
      icon: MessageCircle,
      title: tt("Support", "Taageero"),
      desc: tt("Replies to your help requests", "Jawaabaha codsiyadaada taageerada"),
    },
  ];

  return (
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          // The failed-history copy says "Pull down to retry"; the ScrollView
          // had no RefreshControl, so that instruction did nothing.
          <RefreshControl refreshing={refreshingHistory} onRefresh={onRefreshHistory} tintColor={COLORS.primary} />
        }
      >
        {/* Intro */}
        <View style={styles.iconWrap}>
          <Bell size={32} color={COLORS.primary} />
        </View>
        <Text style={styles.intro}>
          {locale === "en"
            ? "Choose which updates count toward the unread badge on this device. All messages stay in your inbox."
            : "Dooro ogeysiisyada aan la akhrin ee qalabkani tirinayo. Dhammaan farriimaha way kuu kaydsan yihiin."}
        </Text>

        {/* Toggle Settings */}
        {items.map((item) => (
          <View key={item.key} style={styles.settingCard}>
            <View style={styles.settingIcon}>
              <item.icon size={20} color={COLORS.primary} />
            </View>
            <View style={styles.settingTextBlock}>
              <Text style={styles.settingTitle}>{item.title}</Text>
              <Text style={styles.settingDesc}>{item.desc}</Text>
            </View>
            <Switch
              accessibilityLabel={item.title}
              disabled={busy}
              value={settings[item.key]}
              onValueChange={() => toggle(item.key)}
              trackColor={{
                false: COLORS.gray200,
                true: COLORS.primary,
              }}
              thumbColor="#fff"
            />
          </View>
        ))}

        {/* Notification History */}
        <Text style={styles.sectionLabel}>
          {locale === "en"
            ? "Recent Notifications"
            : "Ogeysiisyadii Ugu Dambeeyay"}
        </Text>

        {loadingHistory ? (
          // "No notifications yet" while the read is still in flight told the
          // customer their inbox was empty before it had even arrived.
          <View style={styles.emptyCard}>
            <ActivityIndicator color={COLORS.primary} />
          </View>
        ) : history.length === 0 ? (
          <View style={styles.emptyCard}>
            <Bell size={32} color={COLORS.gray300} />
            <Text style={styles.emptyTitle}>
              {historyFailed
                ? locale === "en"
                  ? "Could not load notifications"
                  : "Lama soo qaadan karin ogeysiisyada"
                : locale === "en" ? "No notifications yet" : "Weli ogeysiis ma jiro"}
            </Text>
            <Text style={styles.emptyDesc}>
              {historyFailed
                ? locale === "en"
                  ? "This is a connection problem, not an empty inbox. Pull down to retry."
                  : "Waa dhibaato xiriir, ma aha sanduuq madhan. Hoos u jiid si aad mar kale isku daydo."
                : locale === "en"
                  ? "Your notification history will appear here"
                  : "Taariikhda ogeysiisyadaada halkan ayay ka muuqan doonaan"}
            </Text>
          </View>
        ) : (
          <View style={styles.historyCard}>
            {history.map((item, index) => {
              const Icon = TYPE_ICONS[item.type] ?? Bell;
              return (
                <React.Fragment key={item.id}>
                  {index > 0 && <View style={styles.historyDivider} />}
                  <View style={styles.historyRow}>
                    <Icon color={COLORS.textSecondary} size={18} />
                    <View style={styles.historyTextBlock}>
                      <Text style={styles.historyTitle}>
                        {item.title}
                      </Text>
                      <View style={styles.historyMeta}>
                        <Clock size={10} color={COLORS.textMuted} />
                        <Text style={styles.historyTime}>
                          {formatHistoryDate(item.created_at)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </React.Fragment>
              );
            })}
          </View>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg, paddingBottom: 40 },

  // Intro
  iconWrap: { alignItems: "center", paddingVertical: SPACING.md },
  intro: {
    fontFamily: FONTS.regular, lineHeight: 21, fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    marginBottom: SPACING.xl,
  },

  // Settings
  settingCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  settingIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.softOrange,
    alignItems: "center",
    justifyContent: "center",
  },
  settingTextBlock: { flex: 1 },
  settingTitle: {
    fontSize: 15,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  settingDesc: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },

  // Section label
  sectionLabel: {
    fontSize: 13,
    fontFamily: FONTS.bold,
    color: COLORS.textSecondary,
    marginTop: SPACING.xl,
    marginBottom: SPACING.md,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },

  // History
  historyCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
  },
  historyTextBlock: { flex: 1 },
  historyTitle: {
    fontSize: 14,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  historyMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  historyTime: {
    fontSize: 11,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
  },
  historyDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg + 36 + SPACING.md,
  },

  // Empty state
  emptyCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xxl,
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    marginTop: SPACING.md,
  },
  emptyDesc: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginTop: SPACING.xs,
    textAlign: "center",
  },
});
