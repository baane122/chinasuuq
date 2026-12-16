import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Switch,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  Bell,
  Package,
  Truck,
  Tag,
  Sparkles,
  Clock,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { getNotifications } from "@/db/index";

const NOTIF_KEY = "chinasuuq-notif-settings";

interface NotifSettings {
  orderUpdates: boolean;
  shippingUpdates: boolean;
  promotions: boolean;
  priceDrops: boolean;
}

const defaults: NotifSettings = {
  orderUpdates: true,
  shippingUpdates: true,
  promotions: false,
  priceDrops: true,
};

interface NotificationHistory {
  id: string;
  title: string;
  type: string;
  created_at: string;
}

const TYPE_LABELS: Record<string, string> = {
  order: "📦",
  shipping: "🚚",
  delivered: "✅",
  promo: "🎉",
  payment: "💰",
};

export default function NotificationSettingsScreen() {
  const { locale } = useI18n();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const authReady = useAuthStore((s) => s.initialized);
  const [settings, setSettings] = useState<NotifSettings>(defaults);
  const [history, setHistory] = useState<NotificationHistory[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  // Guests get nothing here: the toggles never reach a server, so showing
  // them would be a placebo. Send them back to sign in first.
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  useEffect(() => {
    if (!authReady) return; // wait for session restore before deciding
    if (!user?.id) {
      Alert.alert(
        tt("Sign in required", "Fadlan soo gal"),
        tt(
          "Notification settings are for signed-in accounts.",
          "Dejinta ogeysiisyada waxaa loogu talagalay xisaabaadka la gali karo."
        ),
        [
          { text: tt("Not now", "Hadda ma aha"), style: "cancel", onPress: () => router.back() },
          { text: tt("Sign in", "Gal"), onPress: () => router.replace("/(auth)/login") },
        ]
      );
    }
  }, [authReady, user?.id]);

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(NOTIF_KEY);
        if (stored) setSettings(JSON.parse(stored));
      } catch (e) {
        console.warn("[notifications:settings] stored preferences unreadable, using defaults", e);
      }
    })();
  }, []);

  // Load notification history
  const loadHistory = React.useCallback(async () => {
    if (!user?.id) {
      setHistory([]);
      setHistoryFailed(false);
      setLoadingHistory(false);
      return;
    }
    setHistoryFailed(false);
    try {
      // Resilient read in db/ — Supabase first, cached rows when offline.
      const rows = await getNotifications(user.id, 10);
      setHistory(
        rows.map((n) => ({ id: n.id, title: n.title, type: n.type, created_at: n.created_at }))
      );
    } catch {
      // A failed read is not an empty inbox — keep the two distinguishable.
      setHistory([]);
      setHistoryFailed(true);
    } finally {
      setLoadingHistory(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const onRefreshHistory = async () => {
    setRefreshingHistory(true);
    await loadHistory();
    setRefreshingHistory(false);
  };

  const toggle = async (key: keyof NotifSettings) => {
    const previous = settings;
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    try {
      await AsyncStorage.setItem(NOTIF_KEY, JSON.stringify(next));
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
      key: "orderUpdates" as const,
      icon: Package,
      title: locale === "en" ? "Order Updates" : "Cusbooneysiinta Dalabka",
      desc:
        locale === "en"
          ? "Status changes for your orders"
          : "Isbeddelka xaaladda dalabkaaga",
    },
    {
      key: "shippingUpdates" as const,
      icon: Truck,
      title: locale === "en" ? "Shipping Updates" : "Cusbooneysiinta Rarka",
      desc:
        locale === "en"
          ? "Tracking and delivery notifications"
          : "Raadraac iyo digniinta gaarsiinta",
    },
    {
      key: "promotions" as const,
      icon: Sparkles,
      title: locale === "en" ? "Promotions" : "Xayaysiisyada",
      desc:
        locale === "en"
          ? "Deals and special offers"
          : "Heshiisyada iyo dalabyada gaarka ah",
    },
    {
      key: "priceDrops" as const,
      icon: Tag,
      title:
        locale === "en" ? "Price Drop Alerts" : "Digniinta Hoos-u-dhaca Qiimaha",
      desc:
        locale === "en"
          ? "When saved products go on sale"
          : "Marka alaabta kaydsan ay hoos u dhacdo",
    },
  ];

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      {/* Header */}
      <ScreenHeader>{locale === "en"
            ? "Notification Settings"
            : "Dejinta Ogeysiisyada"}</ScreenHeader>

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
          <Bell size={48} color={COLORS.primary} />
        </View>
        <Text style={styles.intro}>
          {locale === "en"
            ? "Choose what notifications you want to receive"
            : "Dooro ogeysiisyada aad rabto inaad hesho"}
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
            {history.map((item, index) => (
              <React.Fragment key={item.id}>
                {index > 0 && <View style={styles.historyDivider} />}
                <View style={styles.historyRow}>
                  <Text style={styles.historyEmoji}>
                    {TYPE_LABELS[item.type] || "🔔"}
                  </Text>
                  <View style={styles.historyTextBlock}>
                    <Text style={styles.historyTitle} numberOfLines={1}>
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
            ))}
          </View>
        )}

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  content: { padding: SPACING.lg },

  // Intro
  iconWrap: { alignItems: "center", paddingVertical: SPACING.xl },
  intro: {
    fontSize: 15,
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
  historyEmoji: {
    fontSize: 20,
    width: 36,
    textAlign: "center",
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
