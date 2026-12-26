import { useDockInset } from "@/components/ui/dockMetrics";
import { SHOP_WIDTH, TabWash } from "@/components/home/TabCanvas";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { GlassPressable } from "@/components/ui/Glass";
import { useSavedPicks } from "@/components/home/SavedPicks";
import { expo as appConfig } from "../../app.json";
import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Bell, ChevronRight, LogOut, MapPin, Pencil } from "lucide-react-native";
import { accountArt } from "@/components/profile/ProfileIntro";
import * as Haptics from "expo-haptics";
import { FadeIn } from "@/components/animations/FadeIn";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { isBackendOnline, getOrders, getFavoritesCount } from "@/db/index";
import { StaffEntryBanner } from "@/components/staff/StaffEntryBanner";

type MenuItem = {
  icon: keyof typeof accountArt;
  label: string;
  route: string;
  subtitle?: string;
};
export default function AccountScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <AccountContent key={owner ?? "guest"} />;
}

function AccountContent() {
  const saved = useSavedPicks();
  const dockInset = useDockInset();
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 720 && fontScale <= 1.3;
  const stacked = width < 355 || fontScale > 1.12;
  const { t, locale } = useI18n();
  const so = locale === "so";
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [checkingBackend, setCheckingBackend] = useState(true);
  const [orderCount, setOrderCount] = useState<number | null>(null);
  // Hide count badges while data is unavailable.
  const [favoritesCount, setFavoritesCount] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void isBackendOnline()
        .then((value) => {
          if (active) setBackendOnline(value);
        })
        .catch(() => {
          if (active) setBackendOnline(false);
        })
        .finally(() => {
          if (active) setCheckingBackend(false);
        });
      setOrderCount(null);
      setFavoritesCount(null);
      if (user?.id) {
        void getOrders()
          .then((rows) => {
            if (active) setOrderCount(rows.length);
          })
          .catch(() => {});
        void getFavoritesCount(user.id)
          .then((count) => {
            if (active) setFavoritesCount(count);
          })
          .catch(() => {});
      }
      return () => {
        active = false;
      };
    }, [user?.id]),
  );

  // Guard against a brief window where the store fires a stale / null user
  // object during session hydration. Without this, a guest sees a crash when
  // account.tsx tries to read `user.id` before the real session is loaded.
  const safeUser = user ?? null;
  const displayName =
    safeUser?.full_name?.trim() ||
    user?.email?.split("@")[0] ||
    (locale === "so" ? "Akoonkayga" : "My account");
  const displayEmail = user?.email || "";
  const displayLocation = user?.city?.trim();

  const handleLogout = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Alert.alert(
      t("profile.logout"),
      so ? "Ma rabtaa inaad ka baxdo akoonkaaga?" : "Sign out of your account?",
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
      ],
    );
  };

  const open = (item: Pick<MenuItem, "route">) => {
    Haptics.selectionAsync();
    router.push(item.route as Parameters<typeof router.push>[0]);
  };
  const shortcuts = [
    {
      icon: "order",
      label: so ? "Dalabyo" : "Orders",
      count: user ? orderCount : null,
      route: "/profile/order-history",
    },
    {
      icon: "saved",
      label: so ? "Kaydka" : "Saved",
      count: !user
        ? saved.items.length
        : favoritesCount == null
          ? null
          : favoritesCount + saved.items.length,
      route: "/profile/wishlist",
    },
    { icon: "address", label: so ? "Cinwaanno" : "Addresses", count: null, route: "/profile/addresses" },
    { icon: "wallet", label: so ? "Bixinta" : "Payments", count: null, route: "/profile/payment-methods" },
  ] as const;
  const groups: { title: string; items: MenuItem[] }[] = [
    {
      title: so ? "Akoonkaaga" : "Your account",
      items: [
        {
          icon: "person",
          label: so ? "Xogta shakhsiga" : "Personal information",
          subtitle: so ? "Magac, telefoon iyo ganacsi" : "Name, phone and business",
          route: "/profile/personal-info",
        },
        {
          icon: "security",
          label: so ? "Amniga iyo qalabka" : "Security & devices",
          route: "/profile/security",
        },
        {
          icon: "notifications",
          label: so ? "Dejinta ogeysiisyada" : "Notification settings",
          route: "/notifications/settings",
        },
        {
          icon: "preferences",
          label: t("profile.settings"),
          subtitle: so ? "Luqadda iyo habka rarka" : "Language and shipping preferences",
          route: "/settings",
        },
      ],
    },
    {
      title: so ? "Caawimaad iyo rar" : "Help & delivery",
      items: [
        {
          icon: "help",
          label: t("profile.help"),
          subtitle: so ? "Su’aalaha iyo taageerada" : "Common questions and support",
          route: "/profile/help",
        },
        {
          icon: "delivery",
          label: so ? "Macluumaadka rarka" : "Shipping information",
          route: "/profile/shipping-info",
        },
        { icon: "returns", label: so ? "Dib-u-celinta" : "Returns policy", route: "/profile/returns" },
        { icon: "invitation", label: so ? "Casuum saaxiib" : "Invite friends", route: "/profile/referral" },
      ],
    },
    {
      title: "ChinaSuuq",
      items: [
        { icon: "logo", label: so ? "Ku saabsan ChinaSuuq" : "About ChinaSuuq", route: "/profile/about" },
        {
          icon: "privacy",
          label: so ? "Siyaasadda asturnaanta" : "Privacy policy",
          route: "/profile/privacy",
        },
        { icon: "receipt", label: so ? "Shuruudaha adeegga" : "Terms of service", route: "/profile/terms" },
      ],
    },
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
          <Text accessibilityRole="header" style={styles.title}>
            {t("nav.account")}
          </Text>
          <GlassPressable
            accessibilityRole="button"
            accessibilityLabel={t("nav.notifications")}
            style={styles.notifications}
            onPress={() => router.push("/notifications")}
          >
            <Bell size={20} color={COLORS.black} />
          </GlassPressable>
        </View>
        {/* Profile Card — guest or logged-in */}
        {!user ? (
          <FadeIn fromY={7}>
            <LinearGradient
              colors={["#FFF0DE", "#FFE6CB", "#FFD09A"]}
              start={{ x: 0, y: 0.35 }}
              end={{ x: 1, y: 1 }}
              style={[styles.guestCard, wide && styles.guestWide]}
            >
              <View style={styles.guestHalo} />
              <View style={styles.guestInfo}>
                <Text style={[styles.guestTitle, wide && styles.titleWide]}>
                  {so ? "Soo dhawoow" : "Welcome"}
                </Text>
                <Text style={[styles.guestSub, wide && styles.copyWide]}>
                  {so
                    ? "Soo gal si aad u kaydiso dalabyada iyo cinwaannada."
                    : "Sign in to save orders, addresses and favourites."}
                </Text>
                <GlassPressable
                  tone="primary"
                  accessibilityRole="button"
                  style={styles.signInBtn}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
                  }}
                >
                  <Text style={styles.signInText}>{so ? "Soo gal" : "Sign in"}</Text>
                  <ChevronRight size={16} color={COLORS.black} />
                </GlassPressable>
              </View>
              <Image
                source={require("../../assets/hargeisa/orbit.webp")}
                contentFit="contain"
                style={styles.guestArt}
                accessible={false}
              />
            </LinearGradient>
          </FadeIn>
        ) : (
          <FadeIn duration={260} fromY={7}>
            <LinearGradient
              colors={["#FFF9F0", "#FFE7CF", "#FFBB7A"]}
              locations={[0, 0.5, 1]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={[styles.guestCard, wide && styles.guestWide]}
            >
              <View style={styles.guestHalo} />
              <View style={styles.orbit} />
              <View style={styles.guestInfo}>
                {!!displayLocation && (
                  <View style={styles.locationRow}>
                    <MapPin size={14} strokeWidth={2.4} color={COLORS.primaryDark} />
                    <Text style={styles.location} numberOfLines={1}>
                      {displayLocation}
                    </Text>
                  </View>
                )}
                <Text
                  style={[styles.displayName, stacked && { fontSize: 21 }]}
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {displayName}
                </Text>
                {!!displayEmail && (
                  <Text style={styles.displayEmail} numberOfLines={1} ellipsizeMode="middle">
                    {displayEmail}
                  </Text>
                )}
                <GlassPressable
                  onPress={() => open({ route: "/profile/personal-info" })}
                  style={styles.edit}
                >
                  <Pencil size={14} color={COLORS.black} />
                  <Text style={styles.editText}>{so ? "Beddel xogta" : "Edit profile"}</Text>
                </GlassPressable>
              </View>
              <FadeIn
                delay={90}
                fromY={10}
                duration={420}
                style={[styles.guestArt, stacked && { width: "32%" }]}
              >
                <Image
                  accessible={false}
                  source={accountArt.orbit}
                  style={StyleSheet.absoluteFill}
                  contentFit="contain"
                />
              </FadeIn>
            </LinearGradient>
          </FadeIn>
        )}

        <FadeIn delay={50} fromY={5} style={styles.shortcutRow}>
          {shortcuts.map((item) => (
            <View key={item.route} style={stacked ? styles.two : styles.four}>
              <GlassPressable
                style={[styles.shortcut, stacked && styles.horizontal]}
                onPress={() => open(item)}
              >
                <Image
                  accessible={false}
                  source={accountArt[item.icon]}
                  style={[styles.shortcutImage, stacked && styles.smallImage]}
                  contentFit="contain"
                />
                <Text style={[styles.shortcutLabel, stacked && styles.left]}>{item.label}</Text>
                {!!item.count && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{item.count > 99 ? "99+" : item.count}</Text>
                  </View>
                )}
              </GlassPressable>
            </View>
          ))}
        </FadeIn>

        {/* Staff on the account tab get the same one-tap entry to
            /staff/marketplaces as on home (banner self-hides for non-staff). */}
        {user ? <StaffEntryBanner /> : null}

        {backendOnline === false && !checkingBackend && (
          <View style={styles.backendCard}>
            <Text style={{ color: COLORS.error, fontSize: 13, fontFamily: FONTS.medium }}>
              {so ? "Xiriir ma jiro" : "Offline"}
            </Text>
          </View>
        )}

        <View style={wide && styles.groupsWide}>
          {groups.map((group, i) => (
            <FadeIn key={group.title} delay={90 + i * 35} fromY={6} style={wide && styles.groupWide}>
              <Text accessibilityRole="header" style={[styles.section, wide && styles.headingWide]}>
                {group.title}
              </Text>
              <View style={[styles.menuCard, wide && styles.groupCardWide]}>
                {group.items.map((item, index) => (
                  <React.Fragment key={item.route}>
                    {index > 0 && <View style={styles.menuDivider} />}
                    <Pressable
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.menuItem,
                        wide && styles.roomyItem,
                        pressed && { backgroundColor: COLORS.primaryBg },
                      ]}
                      onPress={() => open(item)}
                    >
                      <Image
                        accessible={false}
                        style={styles.menuIcon}
                        source={accountArt[item.icon]}
                        contentFit="contain"
                      />
                      <View style={styles.menuTextBlock}>
                        <Text style={styles.menuLabel}>{item.label}</Text>
                        {!!item.subtitle && <Text style={styles.menuSubtitle}>{item.subtitle}</Text>}
                      </View>
                      <ChevronRight size={17} color={COLORS.textMuted} />
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            </FadeIn>
          ))}
        </View>
        {user && (
          <GlassPressable onPress={handleLogout} style={styles.logout}>
            <LogOut size={17} color={COLORS.error} />
            <Text style={{ fontFamily: FONTS.semibold, color: COLORS.error, fontSize: 15 }}>
              {t("profile.logout")}
            </Text>
          </GlassPressable>
        )}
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
    width: "100%",
    maxWidth: SHOP_WIDTH,
    alignSelf: "center",
    flex: 1,
  },

  orbit: {
    position: "absolute",
    right: "-5%",
    top: "14%",
    width: "52%",
    height: "68%",
    borderRadius: 220,
    borderColor: "#FFFFFFBD",
    borderWidth: 1,
    transform: [{ rotate: "-30deg" }],
  },
  locationRow: { flexDirection: "row", gap: 4, alignItems: "center", marginBottom: 6 },
  location: { fontFamily: FONTS.semibold, color: COLORS.primaryDark, fontSize: 12, flexShrink: 1 },
  displayName: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 25, letterSpacing: -0.9 },
  displayEmail: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.gray700, marginTop: 4 },
  edit: {
    marginTop: 13,
    gap: 7,
    alignItems: "center",
    alignSelf: "flex-start",
    flexDirection: "row",
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxWidth: "100%",
  },
  editText: { fontFamily: FONTS.semibold, color: COLORS.black, fontSize: 13, flexShrink: 1 },
  shortcutRow: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 12, marginTop: 9 },
  two: { width: "50%", padding: 4 },
  four: { width: "25%", padding: 4 },
  shortcut: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 3,
    paddingVertical: 13,
    borderRadius: 20,
  },
  horizontal: {
    flexDirection: "row",
    justifyContent: "flex-start",
    paddingHorizontal: 10,
    borderRadius: 17,
  },
  shortcutImage: { width: 44, height: 44 },
  smallImage: { width: 31, height: 31 },
  shortcutLabel: {
    color: COLORS.black,
    fontSize: 12,
    fontFamily: FONTS.semibold,
    textAlign: "center",
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  left: { textAlign: "left" },
  badge: {
    position: "absolute",
    right: 5,
    top: 5,
    borderRadius: 11,
    minWidth: 20,
    minHeight: 20,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.darkSurface,
    paddingHorizontal: 4,
  },
  badgeText: { color: COLORS.white, fontSize: 10, fontFamily: FONTS.bold },
  logout: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 24,
    paddingVertical: 13,
    marginTop: 20,
    marginHorizontal: 16,
  },
  heading: {
    paddingHorizontal: 18,
    paddingTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: { flexShrink: 1, color: COLORS.black, fontSize: 30, fontFamily: FONTS.bold, letterSpacing: -1.2 },
  notifications: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
    borderWidth: 1,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  section: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.black,
    letterSpacing: -0.4,
    marginHorizontal: 19,
    marginTop: 24,
  },
  // Guest sign-in card
  guestCard: {
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: "#FFD6AF",
    paddingLeft: 20,
    paddingRight: 12,
    paddingVertical: 18,
  },
  guestHalo: {
    position: "absolute",
    width: "56%",
    aspectRatio: 1,
    right: "-9%",
    top: "6%",
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: "#FFFFFFA6",
    backgroundColor: "#FFF6E755",
  },
  guestWide: { paddingLeft: 32, paddingRight: 52, paddingVertical: 14 },
  titleWide: { fontSize: 31, letterSpacing: -1.2, marginBottom: 8 },
  copyWide: { fontSize: 15, lineHeight: 22, marginBottom: 6 },
  guestArt: { width: "39%", maxWidth: 172, aspectRatio: 1 },
  guestInfo: { flex: 1, minWidth: 0 },
  guestTitle: {
    fontSize: 23,
    letterSpacing: -0.8,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: 5,
  },
  guestSub: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.gray700, lineHeight: 18 },
  signInBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingHorizontal: SPACING.lg,
    marginTop: 12,
    minHeight: 44,
    justifyContent: "center",
    borderRadius: RADIUS.pill,
  },
  signInText: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  // Backend status
  backendCard: {
    backgroundColor: COLORS.errorBg,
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

  // Menu
  groupsWide: { paddingHorizontal: SPACING.lg, flexDirection: "row", flexWrap: "wrap", columnGap: "2%" },
  groupWide: { width: "49%" },
  groupCardWide: { marginHorizontal: 0, flexGrow: 1 },
  roomyItem: { flexGrow: 1 },
  headingWide: { marginHorizontal: 2 },
  menuCard: {
    shadowColor: "#7B4422",
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    elevation: 1,
    backgroundColor: COLORS.white,
    borderRadius: 23,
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
  menuIcon: { width: 36, height: 36, marginRight: 14 },
  menuLabel: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: FONTS.semibold,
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
    backgroundColor: COLORS.gray100,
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
