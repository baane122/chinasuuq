/**
 * StaffMarketplaceCard
 * 
 * Enhanced marketplace card showing session status and a jump into the
 * marketplace webview. The real cookie sync lives in the webview header
 * (src/components/staff/StaffMarketplaceBrowser.tsx syncSession) — this card only navigates
 * there; duplicating the native cookie-jar logic here would drift.
 */
import { GlassPressable } from "@/components/ui/Glass";
import React, { useState, useEffect } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { ExternalLink } from "lucide-react-native";
import { useI18n } from "@/lib/i18n";
import { nativeCookiesLikelyAvailable } from "@/lib/nativeCookies";
import { fetchMarketplaceSession } from "@/lib/supabase";
import type { MarketplaceSessionResult } from "@/lib/supabase";
import type { StaffMarketplace } from "@/lib/staffMarketplaceCatalog";

interface Props {
  marketplace: StaffMarketplace;
}

export function StaffMarketplaceCard({ marketplace }: Props) {
  const router = useRouter();
  const { locale } = useI18n();
  const t = (en: string, so: string) => locale === "so" ? so : en;
  const [result, setResult] = useState<MarketplaceSessionResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSession();
  }, [marketplace.id]);

  async function loadSession() {
    setLoading(true);
    // Returns a result rather than null so a network failure cannot be drawn
    // as "No Session": that wording tells a staff member their shared login is
    // gone, and they will re-log-in or escalate over a read that simply timed
    // out. "Unknown" is the honest answer, and it is tappable.
    const data = await fetchMarketplaceSession(marketplace.id);
    setResult(data);
    setLoading(false);
  }

  /**
   * Open this marketplace's webview. Staff log in there, then tap
   * "Sync session" in the webview header — that screen owns the native
   * cookie-jar read + marketplace-session-sync upload.
   */
  function handleOpen() {
    router.push({ pathname: "/staff/browser/[marketplace]", params: { marketplace: marketplace.id } });
  }

  const session = result?.session ?? null;
  const failed = result?.failed === true;

  const statusLabel = loading
    ? t("Checking…", "Waa la hubinayaa…")
    : !session
      ? failed
        ? t("Unknown", "Lama oga")
        : t("No Session", "Lama gelin")
      : failed
        ? t("Last known", "Xogtii ugu dambeysay")
        : t("Session saved", "Waa la kaydiyey");

  const statusColor = loading ? COLORS.textSecondary : failed ? "#915500" : session ? "#146444" : COLORS.error;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.info}>
          <Text style={styles.name}>{marketplace.name}</Text>
          <Text style={styles.domain}>{new URL(marketplace.homeUrl).hostname}</Text>
        </View>

        <TouchableOpacity
          style={[styles.status, { backgroundColor: statusColor + "12" }]}
          accessibilityRole="button"
          accessibilityLabel={marketplace.name + " · " + statusLabel}
          accessibilityHint={t("Check the session again", "Mar kale hubi gelitaanka")}
          accessibilityState={{ busy: loading, disabled: loading }}
          onPress={loadSession}
          disabled={loading}
        >
          <View style={[styles.dot, { backgroundColor: statusColor }]} />
          <Text style={[styles.statusText, { color: statusColor }]}>
            {statusLabel}
          </Text>
        </TouchableOpacity>
      </View>

      <GlassPressable tone="peach" style={styles.syncButton} onPress={handleOpen}
        accessibilityLabel={t("Open ", "Fur ") + marketplace.name}>
        <ExternalLink size={17} color={COLORS.black} />
        <Text style={styles.syncText}>{t("Open supplier site", "Fur bogga alaab-qeybiyaha")}</Text>
      </GlassPressable>

      <Text style={styles.syncHint}>
        {nativeCookiesLikelyAvailable()
          ? t("Sign in on the supplier site to sync a session.", "Gal bogga alaab-qeybiyaha si aad u cusboonaysiiso gelitaanka.")
          : t("Session sync is unavailable in this app build.", "Noocan abka ma taageero wadaagista gelitaanka.")}
      </Text>

      {failed && !loading && (
        // Says which of the two it is: the read failed, or the login really is
        // missing. Tapping the chip above retries without leaving the screen.
        <Text style={styles.syncHint}>
          {t("Couldn’t check the shared session. Tap the status to retry.", "Gelitaanka lama hubin karin. Taabo xaaladda si aad mar kale u hubiso.")}
        </Text>
      )}

      {session?.cookiesUpdatedAt && (
        <Text style={styles.timestamp}>
          {t("Last sync", "Cusboonaysiintii ugu dambeysay")} · {new Date(session.cookiesUpdatedAt).toLocaleString()}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white, borderRadius: RADIUS.xl, padding: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border,
  },
  header: {
    flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
    gap: SPACING.sm, marginBottom: SPACING.md,
  },
  info: { flexGrow: 1, flexBasis: 130 },
  name: { fontSize: 17, fontFamily: FONTS.bold, color: COLORS.black },
  domain: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textSecondary, marginTop: 3 },
  status: {
    flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.pill, gap: 6,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, fontFamily: FONTS.semibold },
  syncButton: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 48,
    padding: SPACING.md, borderRadius: RADIUS.lg, gap: SPACING.sm,
  },
  syncText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
  syncHint: { fontSize: 12, lineHeight: 18, color: COLORS.textSecondary, marginTop: SPACING.sm, textAlign: "center" },
  timestamp: { fontSize: 12, color: COLORS.textSecondary, marginTop: SPACING.sm, textAlign: "center" },
});
