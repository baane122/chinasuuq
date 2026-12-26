import { useDockInset } from "@/components/ui/dockMetrics";
import { SHOP_WIDTH, TabWash } from "@/components/home/TabCanvas";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { GlassPressable, GlassFace } from "@/components/ui/Glass";
import { useSavedPicks } from "@/components/home/SavedPicks";
import { expo as appConfig } from "../../app.json";
import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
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
import { FadeIn } from "@/components/animations/FadeIn";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { isBackendOnline, getOrders, getFavoritesCount } from "@/db/index";
import { StaffEntryBanner } from "@/components/staff/StaffEntryBanner";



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
  const saved = useSavedPicks();
  const dockInset = useDockInset();
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 720 && fontScale <= 1.3;
  const { t, locale } = useI18n();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [checkingBackend, setCheckingBackend] = useState(true);
  const [orderCount, setOrderCount] = useState<number | null>(0);
  // null = the count could not be read, which the row shows as "—" rather than
  // as "0 saved" (the customer would conclude their wishlist was wiped).
  const [favoritesCount, setFavoritesCount] = useState<number | null>(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    void isBackendOnline().then((value) => { if (active) setBackendOnline(value); })
      .catch(() => { if (active) setBackendOnline(false); })
      .finally(() => { if (active) setCheckingBackend(false); });
    setOrderCount(null);
    setFavoritesCount(null);
    if (user?.id) {
      void getOrders().then((rows) => { if (active) setOrderCount(rows.length); }).catch(() => {});
      void getFavoritesCount(user.id).then((count) => { if (active) setFavoritesCount(count); }).catch(() => {});
    }
    return () => { active = false; };
  }, [user?.id]));

  // Guard against a brief window where the store fires a stale / null user
  // object during session hydration. Without this, a guest sees a crash when
  // account.tsx tries to read `user.id` before the real session is loaded.
  const safeUser = user ?? null;
  const displayName = safeUser?.full_name?.trim() || user?.email?.split("@")[0] || (locale === "so" ? "Akoonkayga" : "My account");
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

  const so = locale === "so";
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
      subtitle: so ? "ZAAD, eDahab, EVC Plus iyo kuwo kale" : "ZAAD, eDahab, EVC Plus & more",
      route: "/profile/payment-methods",
    },
    {
      id: "orders",
      icon: <ShoppingBag size={20} color={COLORS.primary} />,
      label: t("profile.myOrders"),
      subtitle: user?.id && orderCount
        ? locale === "en" ? `${orderCount} ${orderCount === 1 ? "order" : "orders"}` : `${orderCount} dalab`
        : locale === "en" ? "Track & manage orders" : "Raadso oo maamul dalabka",
      route: "/profile/order-history",
    },
    {
      id: "wishlist",
      icon: <Heart size={20} color={COLORS.primary} />,
      label: locale === "en" ? "Wishlist" : "Liiska Rabitaanka",
      subtitle: !user && saved.items.length
        ? (locale === "en" ? `${saved.items.length} saved on this device` : `${saved.items.length} ku kaydsan qalabkan`)
        : locale === "en" ? "Products you've saved" : "Alaabta aad kaydsay",
      route: "/profile/wishlist",
    },
    {
      id: "referral",
      icon: <Gift size={20} color={COLORS.primary} />,
      label: so ? "Casuum saaxiib" : "Invite friends",
      subtitle: so ? "La wadaag ChinaSuuq" : "Share ChinaSuuq",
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

  const groups = [
    { title: so ? "Iibsiga" : "Shopping", ids: ["orders", "wishlist", "addresses", "payments"] },
    { title: so ? "Akoonkaaga" : "Your account", ids: ["personal", "security", "notifications-settings", "settings", "referral"] },
    { title: so ? "Caawimaad" : "Help & delivery", ids: ["help", "shipping-info", "returns"] },
    { title: so ? "ChinaSuuq" : "ChinaSuuq", ids: ["about", "privacy", "terms", ...(user ? ["logout"] : [])] },
  ];
  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <TabWash />
      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: dockInset + 16 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>{t("nav.account")}</Text>
          <GlassPressable accessibilityRole="button" accessibilityLabel={t("nav.notifications")}
            style={styles.notifications} onPress={() => router.push("/notifications")}><Bell size={20} color={COLORS.black} /></GlassPressable>
        </View>
        {/* Profile Card — guest or logged-in */}
        {!user ? (
          <FadeIn fromY={7}>
            <LinearGradient
              colors={["#FFF0DE", "#FFE6CB", "#FFD09A"]}
              start={{ x: 0, y: 0.35 }} end={{ x: 1, y: 1 }}
              style={[styles.guestCard, wide && styles.guestWide]}
            >
              <View style={styles.guestHalo} />
              <View style={styles.guestInfo}>
                <Text style={[styles.guestTitle, wide && styles.titleWide]}>
                  {so ? "Soo dhawoow" : "Welcome"}
                </Text>
                <Text style={[styles.guestSub, wide && styles.copyWide]}>{so
                  ? "Soo gal si aad u kaydiso dalabyada iyo cinwaannada."
                  : "Sign in to save orders, addresses and favourites."}</Text>
                <GlassPressable tone="primary" accessibilityRole="button"
                  style={styles.signInBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push({pathname: "/(auth)/login", params: {resume: "1"}});
                  }}
                >
                  <Text style={styles.signInText}>{so ? "Soo gal" : "Sign in"}</Text>
                  <ChevronRight size={16} color={COLORS.black} />
                </GlassPressable>
              </View>
              <Image
                source={require("../../assets/hargeisa/orbit.webp")}
                contentFit="contain" style={styles.guestArt} accessible={false}
              />
            </LinearGradient>
          </FadeIn>
        ) : (
          <View style={styles.profileCard}>
            <GlassFace tone="dark" radius={RADIUS.xl} />
            <View style={styles.profileRow}>
              <View style={styles.avatar}>
                <User size={28} color={COLORS.white} />
              </View>
              <View style={styles.profileInfo}>
                <Text style={styles.displayName}>{displayName}</Text>
                {displayEmail ? (
                  <Text style={styles.displayEmail}>{displayEmail}</Text>
                ) : null}
                <View style={styles.locationRow}>
                  <MapPin size={12} color="rgba(255,255,255,0.6)" />
                  <Text style={styles.displayLocation}>{displayLocation}</Text>
                </View>
              </View>
            </View>

            {/* Stats Row — only real, per-user numbers. The old "Gold Buyer"
                chip and "24/7 Support" stat were hardcoded decoration with no
                data behind them; removed rather than faked. */}
            <View style={styles.statsRow}>
              <Pressable accessibilityRole="button" onPress={() => router.push("/profile/order-history")} style={styles.statItem}>
                <Text style={styles.statValue}>{orderCount ?? "—"}</Text>
                <Text style={styles.statLabel}>{locale === "en" ? "Orders" : "Dalab"}</Text>
              </Pressable>
              <View style={styles.statDivider} />
              <Pressable accessibilityRole="button" onPress={() => router.push("/profile/wishlist")} style={styles.statItem}>
                <Text style={styles.statValue}>{favoritesCount == null ? "—" : favoritesCount + saved.items.length}</Text>
                <Text style={styles.statLabel}>{locale === "en" ? "Saved" : "Kaydka"}</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Staff on the account tab get the same one-tap entry to
            /staff/marketplaces as on home (banner self-hides for non-staff). */}
        {user ? <StaffEntryBanner /> : null}

        {/* Backend Status */}
        {!backendOnline && !checkingBackend && <View
          style={[
            styles.backendCard,
            backendOnline
              ? styles.backendOnline
              : backendOnline === false
              ? styles.backendOffline
              : styles.backendChecking,
          ]}
        >
          <Text style={{ color: COLORS.error, fontSize: 12, fontFamily: FONTS.medium }}>{so ? "Xiriir ma jiro" : "Offline"}</Text>
        </View>}

        <View style={wide && styles.groupsWide}>
          {groups.map((group, i) => (
            <FadeIn key={group.title} delay={i * 42} style={wide && styles.groupWide}>
              <Text accessibilityRole="header" style={[styles.section, wide && styles.headingWide]}>{group.title}</Text>
              <View style={[styles.menuCard, wide && styles.groupCardWide]}>
                {group.ids.map((id, index) => {
                  const item = menuItems.find((entry) => entry.id === id)!;
                  return (
                    <React.Fragment key={item.id}>
                      {index > 0 && <View style={styles.menuDivider} />}
                      <Pressable
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.menuItem, wide && styles.roomyItem, pressed && { backgroundColor: COLORS.softOrange }]}
                        onPress={() => handleMenuPress(item)}
                        android_ripple={{ color: COLORS.gray100 }}
                      >
                        <View style={styles.menuIcon}><GlassFace tone="peach" radius={12} />{item.icon}</View>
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
                  );
                })}
              </View>
            </FadeIn>
          ))}
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.version}>ChinaSuuq v{appConfig.version}</Text>
        </View>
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
    width: "100%", maxWidth: SHOP_WIDTH, alignSelf: "center",
    flex: 1,
  },

  // Dark profile card — matching reference design
  profileCard: {
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    backgroundColor: COLORS.darkSurface,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    shadowColor: COLORS.black,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },

  heading: { paddingHorizontal: 18, paddingTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: COLORS.black, fontSize: 30, fontFamily: FONTS.bold, letterSpacing: -1.2 },
  notifications: { backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  section: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.black, letterSpacing: -0.4, marginHorizontal: 19, marginTop: 24 },
  // Guest sign-in card
  guestCard: {
    overflow: "hidden",
    flexDirection: "row", alignItems: "center", gap: 6,
    marginHorizontal: SPACING.lg, marginTop: SPACING.md, borderRadius: 24,
    paddingLeft: 20, paddingRight: 12, paddingVertical: 18,
  },
  guestHalo: {
    position: "absolute", width: "56%", aspectRatio: 1, right: "-9%", top: "6%", borderRadius: RADIUS.pill,
    borderWidth: 1, borderColor: "#FFFFFFA6", backgroundColor: "#FFF6E755",
  },
  guestWide: { paddingLeft: 32, paddingRight: 52, paddingVertical: 14 },
  titleWide: { fontSize: 31, letterSpacing: -1.2, marginBottom: 8 },
  copyWide: { fontSize: 15, lineHeight: 22, marginBottom: 6 },
  guestArt: { width: "39%", maxWidth: 172, aspectRatio: 1 },
  guestInfo: { flex: 1, minWidth: 0 },
  guestTitle: {
    fontSize: 23, letterSpacing: -0.8, fontFamily: FONTS.bold,
    color: COLORS.black, marginBottom: 5,
  },
  guestSub: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.gray700, lineHeight: 18 },
  signInBtn: {
    flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start",
    paddingHorizontal: SPACING.lg, marginTop: 12,
    minHeight: 44, justifyContent: "center", borderRadius: RADIUS.pill,
  },
  signInText: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: SPACING.md,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  profileInfo: { flex: 1 },
  displayName: {
    fontSize: 18,
    fontFamily: FONTS.bold,
    color: COLORS.white,
    marginBottom: 4,
  },
  displayEmail: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: "rgba(255,255,255,0.6)",
    marginBottom: 4,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  displayLocation: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: FONTS.regular,
    color: "rgba(255,255,255,0.6)",
  },

  // Stats row
  statsRow: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: RADIUS.md,
    paddingVertical: 14,
  },
  statItem: { flex: 1, alignItems: "center" },
  statValue: { fontSize: 20, fontFamily: FONTS.bold, color: COLORS.white, marginBottom: 2 },
  statLabel: { fontSize: 11, color: "rgba(255,255,255,0.78)" },
  statDivider: { width: 1, height: 28, backgroundColor: "rgba(255,255,255,0.12)", alignSelf: "center" },

  // Backend status
  backendCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.pill,
    alignSelf: "center",
  },
  backendOnline: { backgroundColor: "#ECFDF5" },
  backendOffline: { backgroundColor: "#FEF2F2" },
  backendChecking: { backgroundColor: COLORS.gray100 },

  // Menu
  groupsWide: { paddingHorizontal: SPACING.lg, flexDirection: "row", flexWrap: "wrap", columnGap: "2%" },
  groupWide: { width: "49%" },
  groupCardWide: { marginHorizontal: 0, flexGrow: 1 },
  roomyItem: { flexGrow: 1 },
  headingWide: { marginHorizontal: 2 },
  menuCard: {
    shadowColor: "#7B4422", shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.05, elevation: 1,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    marginHorizontal: SPACING.lg,
    marginTop: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: "hidden",
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    minHeight: 52,
  },
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.softOrange,
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  menuLabel: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  menuTextBlock: { flex: 1 },
  menuSubtitle: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  menuDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginLeft: SPACING.lg + 36 + SPACING.md,
  },
  footer: {
    alignItems: "center",
    paddingTop: SPACING.xxxl,
  },
  version: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontFamily: FONTS.regular,
  },

});
