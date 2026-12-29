/**
 * StaffMarketplacesScreen
 *
 * Staff use the same four search routes as shoppers. Supplier sessions are separate.
 */
import { GlassPressable } from "@/components/ui/Glass";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Camera, ChevronDown, ChevronRight, ChevronUp, PanelsTopLeft, Search } from "lucide-react-native";
import { MarketLogo, markets, names } from "@/components/home/SearchMarkets";
import { TabWash } from "@/components/home/TabCanvas";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { STAFF_MARKETPLACES } from "@/lib/staffMarketplaceCatalog";
import { StaffMarketplaceCard } from "@/components/staff/StaffMarketplaceCard";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { isStaffRole } from "@/lib/roles";
import { supabase } from "@/lib/supabase";

export default function StaffMarketplacesScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const authUser = useAuthStore((s) => s.user);
  const authReady = useAuthStore((s) => s.initialized);

  // Staff gate (product decision 2026-10-03: marketplace credentials/session
  // controls are staff-only). Mirrors the profiles.role check in
  // app/staff/browser/[marketplace].tsx — the auth store role is the fast path,
  // the profiles query is the authority.
  const [roleChecked, setRoleChecked] = useState(false);
  const [isStaff, setIsStaff] = useState(false);
  // A failed profiles read is NOT a "not staff" verdict — treating a network
  // blip as an auth failure locked genuine staff out with an auth-looking
  // Alert. roleError distinguishes the two, and Retry re-runs the check.
  const [roleError, setRoleError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!authReady) return; // wait for session restore before deciding
    let alive = true;
    setRoleChecked(false);
    setRoleError(null);
    (async () => {
      if (!authUser?.id) {
        if (alive) { setIsStaff(false); setRoleChecked(true); }
        return;
      }
      const storeRole = String(authUser.role ?? "");
      if (isStaffRole(storeRole)) {
        if (alive) { setIsStaff(true); setRoleChecked(true); }
        return;
      }
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", authUser.id)
          .maybeSingle();
        if (!alive) return;
        if (error) {
          // PostgREST answered (RLS/permission rejection → honest "not
          // staff"); anything else means we never got an answer.
          if (/network|fetch|timeout|Failed to fetch/i.test(String(error.message || ""))) {
            setRoleError(
              tt(
                "Couldn't verify your role — check your connection.",
                "Lama xaqiijin karin booskaaga — fadlan hubi isku xirka."
              )
            );
          } else {
            setIsStaff(false);
          }
        } else {
          const role = String((data as any)?.role ?? "");
          setIsStaff(isStaffRole(role));
        }
      } catch {
        if (alive) {
          setRoleError(
            tt(
              "Couldn't verify your role — check your connection.",
              "Lama xaqiijin karin booskaaga — fadlan hubi isku xirka."
            )
          );
        }
      } finally {
        if (alive) setRoleChecked(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [authReady, authUser?.id, authUser?.role, attempt]);

  useEffect(() => {
    if (roleChecked && !isStaff && !roleError) {
      Alert.alert(
        tt("Staff only", "Shaqaalaha oo kaliya"),
        tt(
          "This screen is for staff accounts only.",
          "Shaashaddan waa kuwa shaqaalaha ah oo kaliya."
        ),
        [{ text: tt("OK", "Hagaag"), onPress: () => router.replace("/(tabs)/home") }]
      );
    }
  }, [roleChecked, isStaff, roleError]);

  if (!roleChecked) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="small" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (roleError && !isStaff) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/home">{tt("Unified Market", "Suuqa mideysan")}</ScreenHeader>
        <ScrollView contentContainerStyle={styles.notice}>
          <Text style={styles.noticeText}>
            {roleError}
          </Text>
          <GlassPressable tone="primary"
            onPress={() => setAttempt((a) => a + 1)}
            style={styles.noticeAction}
          >
            <Text style={styles.noticeActionText}>
              {tt("Retry", "Isku day mar kale")}
            </Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!isStaff) {
    /* A bare `return null` left a blank white screen. The alert above is
       dismissible (Android hardware back / tap outside), and once dismissed the
       user was stranded with no header and no way out. */
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/home">{tt("Unified Market", "Suuqa mideysan")}</ScreenHeader>
        <ScrollView contentContainerStyle={styles.notice}>
          <Text style={styles.noticeText}>
            {tt(
              "This screen is for staff accounts only. Sign in with a staff account to manage marketplace sessions.",
              "Shaashaddan waa kuwa shaqaalaha ah oo kaliya. Gal akoon shaqaale si aad u maamusho fadhiga suuqyada."
            )}
          </Text>
          <GlassPressable tone="primary"
            onPress={() => router.replace("/(auth)/login")}
            style={styles.noticeAction}
          >
            <Text style={styles.noticeActionText}>
              {tt("Sign in", "Gal")}
            </Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/(tabs)/home">{tt("Unified Market", "Suuqa mideysan")}</ScreenHeader>
      <StaffMarketTools key={authUser?.id} />
    </SafeAreaView>
  );
}

function StaffMarketTools() {
  const router = useRouter();
  const { locale } = useI18n();
  const t = (en: string, so: string) => locale === "so" ? so : en;
  const [showSuppliers, setShowSuppliers] = useState(false);

  return (
    <View style={{ flex: 1 }}>
      <TabWash />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.heading} accessibilityRole="header">{t("Find a product", "Raadi alaab")}</Text>
        <Text style={styles.hint}>{t(
          "Choose a marketplace or search the ChinaSuuq catalogue. Live search depends on your access and the available credits.",
          "Dooro suuq ama ka raadi liiska ChinaSuuq. Raadinta tooska ahi waxay ku xiran tahay oggolaanshahaaga iyo dhibcaha haray."
        )}</Text>
        <View style={styles.actions}>
          <GlassPressable tone="primary" style={styles.search} onPress={() => router.push("/search")}>
            <Search size={19} color={COLORS.black} />
            <Text style={styles.searchText}>{t("Name or link", "Magac ama link")}</Text>
          </GlassPressable>
          <GlassPressable style={styles.search} onPress={() => router.push({ pathname: "/search", params: { mode: "image" } })}>
            <Camera size={19} color={COLORS.primaryDark} />
            <Text style={styles.searchText}>{t("Photo", "Sawir")}</Text>
          </GlassPressable>
        </View>
        <View style={styles.grid}>
          {markets.map(market => (
            <GlassPressable
              key={market} style={styles.market}
              accessibilityLabel={market === "yiwugo" ? names[market] + t(" catalogue", " liiska alaabta") : names[market]}
              onPress={() => router.push({ pathname: "/search", params: { marketplace: market } })}
            >
              <View style={styles.row}>
                <MarketLogo market={market} size={32} />
                <ChevronRight size={17} color={COLORS.textMuted} />
              </View>
              <Text style={styles.marketName}>{names[market]}</Text>
              {market === "yiwugo" && <Text style={styles.note}>{t("Catalogue only", "Liiska oo keliya")}</Text>}
            </GlassPressable>
          ))}
        </View>

        <GlassPressable tone="peach" accessibilityState={{ expanded: showSuppliers }}
          style={styles.tools} onPress={() => setShowSuppliers(open => !open)}>
          <PanelsTopLeft size={18} color={COLORS.primaryDark} />
          <Text style={styles.toolTitle}>{t("Supplier tools", "Qalabka alaab-qeybiyeyaasha")}</Text>
          {showSuppliers ? <ChevronUp size={19} color={COLORS.primaryDark} /> : <ChevronDown size={19} color={COLORS.primaryDark} />}
        </GlassPressable>
        {showSuppliers && (
          <>
            <Text style={styles.hint}>{t(
              "Use these sites for manual checks and supplier sign-ins. They have separate sessions from Unified Market.",
              "Bogaggan u isticmaal hubinta alaabta iyo gelitaanka akoonnada alaab-qeybiyeyaasha. Waxay ka madax bannaan yihiin suuqa mideysan."
            )}</Text>
            {STAFF_MARKETPLACES.map(mp => <StaffMarketplaceCard key={mp.id} marketplace={mp} />)}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  notice: {
    flexGrow: 1, width: "100%", maxWidth: 460, alignSelf: "center",
    alignItems: "center", justifyContent: "center", gap: SPACING.lg, padding: SPACING.xl,
  },
  noticeText: { fontSize: 15, fontFamily: FONTS.regular, lineHeight: 22, color: COLORS.textSecondary, textAlign: "center" },
  noticeAction: { minHeight: 48, borderRadius: RADIUS.pill, paddingHorizontal: SPACING.xxl, justifyContent: "center" },
  noticeActionText: { textAlign: "center", color: COLORS.black, fontSize: 15, fontFamily: FONTS.semibold },
  scroll: { width: "100%", maxWidth: 680, alignSelf: "center", padding: SPACING.lg, gap: SPACING.md },
  heading: { color: COLORS.black, fontFamily: FONTS.bold, fontSize: 22, letterSpacing: -0.5 },
  hint: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 21, fontFamily: FONTS.regular },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm },
  search: {
    flexGrow: 1, maxWidth: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: SPACING.sm,
    borderRadius: RADIUS.pill, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, minHeight: 52,
  },
  searchText: { textAlign: "center", flexShrink: 1, color: COLORS.black, fontFamily: FONTS.bold, fontSize: 15 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.md },
  market: { flexBasis: "46%", flexGrow: 1, minWidth: 125, padding: SPACING.lg, gap: SPACING.sm, borderRadius: RADIUS.xl },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  marketName: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.black },
  note: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.primaryDark },
  tools: {
    flexDirection: "row", alignItems: "center", gap: SPACING.sm, minHeight: 52, marginTop: SPACING.sm,
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderRadius: RADIUS.lg,
  },
  toolTitle: { flex: 1, color: COLORS.primaryDark, fontFamily: FONTS.semibold, fontSize: 14 },
});
