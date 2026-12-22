import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  ShoppingBag,
  CreditCard,
  Settings,
  HelpCircle,
  LogOut,
  User,
  ChevronRight,
  MapPin,
  Home,
  Heart,
  Gift,
  Info,
  FileText,
  Shield,
  RotateCcw,
  Truck,
  Bell,
  ShieldCheck,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { isBackendOnline, getOrders, getFavoritesCount } from "@/db/index";
import { StaffEntryBanner } from "@/components/staff/StaffEntryBanner";

const ACCOUNT_IMG = require("../../assets/hargeisa/orbit.webp");

type MenuItem = {
  id: string;
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  route?: string;
  textColor?: string;
  destructive?: boolean;
};

export default function AccountScreen() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [checkingBackend, setCheckingBackend] = useState(true);
  const [orderCount, setOrderCount] = useState(0);
  // null = the count could not be read, which the row shows as "—" rather than
  // as "0 saved" (the customer would conclude their wishlist was wiped).
  const [favoritesCount, setFavoritesCount] = useState<number | null>(0);

  useEffect(() => {
    (async () => {
      try {
        const online = await isBackendOnline();
        setBackendOnline(online);
      } catch (e) {
        console.warn("[account] backend check failed", e);
        setBackendOnline(false);
      } finally {
        setCheckingBackend(false);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        // getOrders() is the device history. For signed-in users the db layer
        // scopes it per-user; a guest's count would be device-wide and get
        // mislabeled as "their orders" — so guests get 0 and no count row.
        if (!user?.id) { setOrderCount(0); return; }
        const orders = await getOrders();
        setOrderCount(orders?.length ?? 0);
      } catch (e) {
        // The badge is decorative; a failure must not blank the row silently
        // without a trace for support to find.
        console.warn("[account] order count failed", e);
        setOrderCount(0);
      }
    })();
  }, [user?.id]);

  useEffect(() => {
    (async () => {
      try {
        if (!user?.id) { setFavoritesCount(0); return; }
        // Counted server-side. This used to download the whole wishlist — every
        // saved row with its full product embed — to read `.length`.
        setFavoritesCount(await getFavoritesCount(user.id));
      } catch (e) {
        console.warn("[account] favorites count failed", e);
        setFavoritesCount(null);
      }
    })();
  }, [user?.id]);

  // Guard against a brief window where the store fires a stale / null user
  // object during session hydration. Without this, a guest sees a crash when
  // account.tsx tries to read `user.id` before the real session is loaded.
  const safeUser = user ?? null;
  const displayName = safeUser?.full_name || "Guest User";
  const displayEmail = user?.email || "";
  const displayLocation = user?.city || "Somalia";

  const handleLogout = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      t("profile.logout"),
      "Are you sure you want to log out?",
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("profile.logout"),
          style: "destructive",
          onPress: async () => {
            await signOut();
            router.replace("/(auth)/login");
          },
        },
      ]
    );
  };

  const handleMenuPress = (item: MenuItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (item.destructive) {
      handleLogout();
      return;
    }
    if (item.route) {
      router.push(item.route as any);
    }
  };

  const menuItems: MenuItem[] = [
    {
      id: "personal",
      icon: <User size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Personal Information" : "Macluumaad Shakhsiyeed",
      subtitle: locale === "en" ? "Name, phone & business details" : "Magac, taleefan & faahfaahin ganacsi",
      route: "/profile/personal-info",
    },
    {
      id: "addresses",
      icon: <Home size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Saved Addresses" : "Cinwaanada Kaydsan",
      subtitle: locale === "en" ? "Delivery addresses in Somalia" : "Cinwaanada gaarsiinta Soomaaliya",
      route: "/profile/addresses",
    },
    {
      id: "payments",
      icon: <CreditCard size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Payment Methods" : "Hababka Lacag Bixinta",
      subtitle: "ZAAD, Edahab, EVC Plus & more",
      route: "/profile/payment-methods",
    },
    {
      id: "orders",
      icon: <ShoppingBag size={20} color={COLORS.primary} />,
      label: t("profile.myOrders"),
      subtitle: user?.id && orderCount
        ? locale === "en" ? `${orderCount} order(s)` : `${orderCount} dalab`
        : locale === "en" ? "Track & manage orders" : "Raadso oo maamul dalabka",
      route: "/profile/order-history",
    },
    {
      id: "wishlist",
      icon: <Heart size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Wishlist" : "Liiska Rabitaanka",
      subtitle: locale === "en" ? "Products you've saved" : "Alaabta aad kaydsay",
      route: "/profile/wishlist",
    },
    {
      id: "referral",
      icon: <Gift size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Refer & Earn" : "Ku soo jeedi & Lacag",
      subtitle: locale === "en" ? "Invite friends, get rewards" : "Soo dhawoow saaxiibada, hel abaalmarino",
      route: "/profile/referral",
    },
    {
      id: "settings",
      icon: <Settings size={20} color={COLORS.primary} />,
      label: t("profile.settings"),
      subtitle: locale === "en" ? "Language & shipping preference" : "Luqadda & doorashada rarka",
      route: "/settings",
    },
    {
      id: "about",
      icon: <Info size={20} color={COLORS.primary} />,
      label: locale === "en" ? "About" : "Ku saabsan",
      subtitle: locale === "en" ? "App info & legal" : "Macluumaad app & sharciga",
      route: "/profile/about",
    },
    {
      id: "shipping-info",
      icon: <Truck size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Shipping Info" : "Macluumaadka Rarka",
      subtitle: locale === "en" ? "Air & sea freight details" : "Faahfaahinta rarka hawada & badda",
      route: "/profile/shipping-info",
    },
    {
      id: "returns",
      icon: <RotateCcw size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Returns Policy" : "Dib-u-celinta",
      subtitle: locale === "en" ? "7-day return window" : "Fasax dib-u-celin 7 maalmood",
      route: "/profile/returns",
    },
    {
      id: "notifications-settings",
      icon: <Bell size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Notification Settings" : "Dejinta Ogeysiisyada",
      subtitle: locale === "en" ? "Manage push notifications" : "Maamul ogeysiisyada",
      route: "/notifications/settings",
    },
    {
      id: "security",
      icon: <ShieldCheck size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Security & Devices" : "Ammaan & Qalab",
      subtitle: locale === "en" ? "Signed-in phones & sessions" : "Taleefannada galay & fadhiyada",
      route: "/profile/security",
    },
    {
      id: "help",
      icon: <HelpCircle size={20} color={COLORS.primary} />,
      label: t("profile.help"),
      subtitle: locale === "en" ? "FAQs & contact support" : "Su'aalo & taageero xiriir",
      route: "/profile/help",
    },
    {
      id: "terms",
      icon: <FileText size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Terms of Service" : "Shuruucda Adeega",
      subtitle: locale === "en" ? "Legal terms & conditions" : "Shuruucda sharciga ah",
      route: "/profile/terms",
    },
    {
      id: "privacy",
      icon: <Shield size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Privacy Policy" : "Siyaasadda Arrimaha Gaarka",
      subtitle: locale === "en" ? "Data protection info" : "Macluumaadka ilaalinta xogta",
      route: "/profile/privacy",
    },
    {
      id: "logout",
      icon: <LogOut size={20} color={COLORS.error} />,
      label: t("profile.logout"),
      textColor: COLORS.error,
      destructive: true,
    },
  ];

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.contentBody}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle} accessibilityRole="header">{t("nav.account")}</Text>
          <View
            style={[
              styles.backendCard,
              backendOnline
                ? styles.backendOnline
                : backendOnline === false
                ? styles.backendOffline
                : styles.backendChecking,
            ]}
          >
            {checkingBackend ? (
              <ActivityIndicator size="small" color={COLORS.textSecondary} />
            ) : backendOnline ? (
              <Text style={[styles.backendText, { color: "#167347" }]}>✓ Online</Text>
            ) : (
              <Text style={[styles.backendText, { color: COLORS.error }]}>✕ Offline</Text>
            )}
          </View>
        </View>

        {/* Profile Card — guest or logged-in */}
        {!user ? (
          <View style={styles.guestCard}>
            <View style={styles.guestRow}>
              <View style={styles.guestInfo}>
                <Text style={styles.guestTitle}>
                  {locale === "en" ? "Welcome, Guest" : "Ku soo dhawoobo, Marti"}
                </Text>
                <Text style={styles.guestSub}>
                  {locale === "en"
                    ? "Sign in to save orders, addresses & wishlist"
                    : "Ku soo dhawoobo si aad u kaydiso dalabka, cinwaanada & liiska"}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.signInBtn, pressed && { opacity: 0.8 }]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push("/(auth)/login");
                  }}
                >
                  <Text style={styles.signInText}>
                    {locale === "en" ? "Sign In" : "Gal"}
                  </Text>
                </Pressable>
              </View>
              <Image source={ACCOUNT_IMG} style={styles.heroImg} contentFit="contain" accessible={false} />
            </View>
          </View>
        ) : (
          <View style={styles.profileCard}>
            <View style={styles.profileRow}>
              <View style={styles.avatar}>
                <User size={27} color={COLORS.primary} />
              </View>
              <View style={styles.profileInfo}>
                <Text style={styles.displayName}>{displayName}</Text>
                {displayEmail ? (
                  <Text style={styles.displayEmail}>{displayEmail}</Text>
                ) : null}
                <View style={styles.locationRow}>
                  <MapPin size={14} color={COLORS.primary} />
                  <Text style={styles.displayLocation}>{displayLocation}</Text>
                </View>
              </View>
            </View>

            {/* Stats Row — only real, per-user numbers. The old "Gold Buyer"
                chip and "24/7 Support" stat were hardcoded decoration with no
                data behind them; removed rather than faked. */}
            <View style={styles.statsRow}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{orderCount}</Text>
                <Text style={styles.statLabel}>{locale === "en" ? "Orders" : "Dalab"}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{favoritesCount ?? "—"}</Text>
                <Text style={styles.statLabel}>{locale === "en" ? "Saved" : "Kaydka"}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Staff on the account tab get the same one-tap entry to
            /staff/marketplaces as on home (banner self-hides for non-staff). */}
        {user ? <StaffEntryBanner /> : null}

        {/* Menu List */}
        <View style={styles.menuCard}>
          {menuItems.map((item, index) => (
            <React.Fragment key={item.id}>
              {index > 0 && <View style={styles.menuDivider} />}
              <Pressable
                style={({ pressed }) => [styles.menuItem, pressed && styles.menuPressed]}
                accessibilityRole="button"
                onPress={() => handleMenuPress(item)}
                android_ripple={{ color: COLORS.softOrange }}
              >
                <View style={[styles.menuIcon, item.destructive && styles.dangerIcon]}>{item.icon}</View>
                <View style={styles.menuTextBlock}>
                  <Text
                    style={[
                      styles.menuLabel,
                      item.textColor ? { color: item.textColor } : null,
                    ]}
                  >
                    {item.label}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.menuSubtitle}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                <ChevronRight size={18} color={COLORS.gray400} />
              </Pressable>
            </React.Fragment>
          ))}
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.version}>ChinaSuuq v1.0.0</Text>
        </View>

        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.warmWhite,
  },
  content: {
    flex: 1,
  },

  contentBody: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 760,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    gap: SPACING.sm,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: 28,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    letterSpacing: -1.1,
  },
  profileCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.xxl,
    padding: SPACING.lg,
    shadowColor: "#743B0F",
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },
  heroImg: {
    width: "35%",
    maxWidth: 150,
    aspectRatio: 1,
  },
  guestCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.softOrange,
    borderWidth: 1,
    borderColor: "#FFDFC2",
    borderRadius: RADIUS.xxl,
    padding: SPACING.lg,
  },
  guestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  guestInfo: { flex: 1 },
  guestTitle: {
    fontSize: 20,
    fontFamily: FONTS.bold,
    letterSpacing: -0.6,
    color: COLORS.black,
    marginBottom: SPACING.xs,
  },
  guestSub: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  signInBtn: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: 44,
    marginTop: SPACING.md,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.xxl,
    paddingVertical: 10,
    borderRadius: RADIUS.pill,
  },
  signInText: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    marginBottom: SPACING.lg,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.softOrange,
    alignItems: "center",
    justifyContent: "center",
  },
  profileInfo: { flex: 1 },
  displayName: {
    fontSize: 20,
    fontFamily: FONTS.bold,
    letterSpacing: -0.5,
    color: COLORS.black,
    marginBottom: SPACING.xs,
  },
  displayEmail: {
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
  },
  displayLocation: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
  },

  // Stats row
  statsRow: {
    flexDirection: "row",
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADIUS.lg,
    paddingVertical: SPACING.md,
  },
  statItem: { flex: 1, alignItems: "center" },
  statValue: { fontSize: 21, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 2 },
  statLabel: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  statDivider: { width: 1, height: 30, backgroundColor: "#F2DBC6", alignSelf: "center" },

  // Backend status
  backendCard: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 30,
    paddingVertical: 5,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.pill,
  },
  backendText: { fontSize: 12, fontFamily: FONTS.semibold },
  backendOnline: { backgroundColor: COLORS.successBg },
  backendOffline: { backgroundColor: COLORS.errorBg },
  backendChecking: { backgroundColor: COLORS.softOrange },

  // Menu
  menuCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xxl,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    minHeight: 68,
  },
  menuPressed: { backgroundColor: COLORS.warmWhite },
  dangerIcon: { backgroundColor: COLORS.errorBg },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: COLORS.primaryBg,
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  menuLabel: {
    fontSize: 15,
    letterSpacing: -0.25,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  menuTextBlock: { flex: 1, marginRight: SPACING.sm },
  menuSubtitle: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: FONTS.regular,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  menuDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg + 40 + SPACING.md,
  },
  footer: {
    alignItems: "center",
    paddingTop: SPACING.xxxl,
  },
  version: {
    fontSize: 13,
    color: COLORS.textMuted,
    fontFamily: FONTS.regular,
  },
  bottomPadding: {
    height: 100,
  },
});
