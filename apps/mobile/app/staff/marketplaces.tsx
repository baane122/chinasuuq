/**
 * StaffMarketplacesScreen
 * 
 * Staff-only view showing all marketplaces with session status and sync controls
 */
import { GlassPressable } from "@/components/ui/Glass";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Cookie } from "lucide-react-native";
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
        <ScreenHeader fallback="/(tabs)/home">{tt("Staff Marketplaces", "Suuqyada Shaqaalaha")}</ScreenHeader>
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
        <ScreenHeader fallback="/(tabs)/home">{tt("Staff Marketplaces", "Suuqyada Shaqaalaha")}</ScreenHeader>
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
      {/* Header */}
      <ScreenHeader fallback="/(tabs)/home">{tt("Staff Marketplaces", "Suuqyada Shaqaalaha")}</ScreenHeader>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.infoBanner}>
          <Cookie size={18} color={COLORS.primaryDark} />
          <Text style={styles.infoText}>
            {tt(
              'Open each marketplace below, log in inside the webview, then tap "Sync session" in the header to save the cookies.',
              'Fur suuq kasta hoos, kudhex gal webview-ka, kadib taabo "Isku xidh fadhiga" ee madaxa si aad u kaydiso cookies-ka.'
            )}
          </Text>
        </View>
        {STAFF_MARKETPLACES.map((mp) => (
          <StaffMarketplaceCard key={mp.id} marketplace={mp} />
        ))}
      </ScrollView>
    </SafeAreaView>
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
  infoBanner: {
    flexDirection: "row", alignItems: "flex-start", backgroundColor: COLORS.softOrange,
    padding: SPACING.lg, borderRadius: RADIUS.lg, gap: SPACING.sm,
  },
  infoText: { flex: 1, fontSize: 13, fontFamily: FONTS.medium, color: COLORS.primaryDark, lineHeight: 19 },
});
