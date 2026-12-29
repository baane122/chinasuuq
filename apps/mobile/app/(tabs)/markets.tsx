import { GlassPressable } from "@/components/ui/Glass";
import React from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { MapPin, ShoppingBag, Globe, Search, ScanLine, Truck } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { SHOP_WIDTH, TabWash } from "@/components/home/TabCanvas";
import { useDockInset } from "@/components/ui/dockMetrics";
import { FadeIn } from "@/components/animations/FadeIn";
import { MarketLogo, markets, names } from "@/components/home/SearchMarkets";
import { apiConfigured, type MarketId } from "@/lib/marketApi";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";

const bag = require("../../assets/hargeisa/orbit.webp");
const hints: Record<MarketId, [string, string]> = {
  "1688": ["Wholesale goods and factory suppliers", "Alaab jumlo iyo warshado"],
  alibaba: ["International wholesale suppliers", "Alaab-qeybiyeyaasha caalamka"],
  yiwugo: ["Small goods from Yiwu Trade City", "Alaab yaryar oo laga helo Yiwu"],
  chinagoods: ["Yiwu shops and everyday essentials", "Dukaamada Yiwu iyo alaabta maalinlaha ah"],
};

export default function MarketsTab() {
  const { locale, setLocale } = useI18n();
  const router = useRouter();
  const dockInset = useDockInset();
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 700 && fontScale <= 1.3;
  const compact = width < 360;
  const cartCount = useCartStore((s) => s.items.length);
  const staff = useAuthStore(s => s.isStaff);
  const city = useAuthStore((s) => s.user?.city);

  const openMarket = (id: MarketId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: "/search", params: { marketplace: id } });
  };

  const toggleLanguage = () => {
    Haptics.selectionAsync();
    setLocale(locale === "en" ? "so" : "en");
  };

  const l = (en: string, so: string) => (locale === "en" ? en : so);

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
        <TabWash />
        <View style={styles.header}>
          <View style={styles.info}>
            <Text accessibilityRole="header" style={styles.headerTitle}>{l("Markets", "Suuqyada")}</Text>
            <View style={styles.location}>
              <MapPin size={14} color={COLORS.primary} />
              <Text style={styles.city} numberOfLines={1}>
                {city || l("Somalia", "Soomaaliya")}
              </Text>
            </View>
          </View>
          <GlassPressable
            accessibilityRole="button"
            accessibilityLabel={l("Switch to Somali", "U beddel Ingiriisi")}
            style={[styles.tool, styles.language]}
            onPress={toggleLanguage}
          >
            <Globe size={16} color={COLORS.black} />
            <Text style={styles.languageText}>{l("SO", "EN")}</Text>
          </GlassPressable>
          <GlassPressable
            accessibilityRole="button"
            accessibilityLabel={l("Basket", "Dambiisha") + ", " + cartCount}
            style={styles.tool}
            onPress={() => router.push("/cart")}
          >
            <ShoppingBag size={20} color={COLORS.black} />
            {cartCount > 0 && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{cartCount > 99 ? "99+" : cartCount}</Text>
              </View>
            )}
          </GlassPressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingBottom: dockInset + 16 }]}>
          <LinearGradient
            colors={["#FFE0BE", "#FFF0DA", "#FFCC95"]}
            start={{ x: 0, y: 0.8 }}
            end={{ x: 1, y: 0 }}
            style={[styles.invite, wide && styles.inviteWide]}
          >
            <View style={styles.halo} />
            <Image source={bag} contentFit="contain" style={styles.bag} accessible={false} />
            <View style={[styles.inviteCopy, wide && styles.copyWide]}>
              <Text style={[styles.inviteTitle, wide && styles.titleWide]}>{l("Find a product", "Raadi badeeco")}</Text>
              <Text style={[styles.inviteHint, wide && styles.hintWide]}>{l("Enter a name or paste a link.", "Geli magac ama link.")}</Text>
              <View style={styles.actions}>
                <GlassPressable
                  accessibilityRole="button"
                  style={styles.search}
                  onPress={() => router.push("/search")}
                >
                  <Search size={16} color={COLORS.black} />
                  <Text style={styles.searchText}>{l("Search", "Raadi")}</Text>
                </GlassPressable>
                <GlassPressable tone="primary"
                    accessibilityRole="button"
                    accessibilityLabel={l("Find by photo", "Sawir ku raadi")}
                    style={styles.photo}
                    onPress={() => router.push("/search?photo=1")}
                  >
                    <ScanLine size={20} color={COLORS.black} />
                </GlassPressable>
              </View>
            </View>
          </LinearGradient>

          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {l("Browse by market", "Dooro suuq")}
          </Text>
          <FadeIn style={[styles.list, wide && styles.listWide]} fromY={7}>
            {markets.map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={l("Search ", "Ka raadi ") + names[id]}
                style={({ pressed }) => [styles.card, wide && styles.cardWide, compact && styles.cardSmall, pressed && styles.cardPressed]}
                onPress={() => openMarket(id)}
              >
                <MarketLogo market={id} size={compact ? 40 : wide ? 52 : 46} />
                <View style={styles.info}>
                  <Text style={styles.name}>{names[id]}</Text>
                  <Text style={styles.desc}>{l(...hints[id])}</Text>
                </View>
                <View style={styles.arrow}>
                  <Search size={17} color="#B14A0A" strokeWidth={2.1} />
                </View>
              </Pressable>
            ))}
          </FadeIn>
          {!apiConfigured && (
            <Text style={styles.offline}>
              {staff ? l("Search one live market at a time. YiwuGo is catalogue only.", "Hal suuq mar ka raadi. YiwuGo waxa laga heli karaa liiska oo keliya.")
                : l("Browse products in the ChinaSuuq catalogue.",
                "Ka eeg alaabta liiska ChinaSuuq.")}
            </Text>
          )}

          <View style={styles.note}>
            <Truck size={19} color="#B14A0A" />
            <Text style={styles.noteText}>
              {l("Air 7–14 days · Sea 25–35 days to Somalia", "Hawada 7–14 maalmood · Badda 25–35 maalmood ilaa Soomaaliya")}
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: {
    width: "100%", maxWidth: SHOP_WIDTH, alignSelf: "center",
    flexDirection: "row", alignItems: "center", gap: SPACING.sm,
    paddingHorizontal: SPACING.lg, paddingTop: SPACING.md, paddingBottom: SPACING.lg,
  },
  headerTitle: { fontSize: 29, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -1.2 },
  location: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  city: { flexShrink: 1, fontSize: 12, fontFamily: FONTS.semibold, color: "#6B5040" },
  tool: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: "#F2E1D2",
    backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center",
  },
  language: { width: "auto", flexDirection: "row", paddingHorizontal: SPACING.md, gap: 5 },
  languageText: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.black },
  badge: {
    position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9,
    backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 4,
  },
  badgeText: { fontSize: 10, fontFamily: FONTS.bold, color: COLORS.white },
  scrollContent: { width: "100%", maxWidth: SHOP_WIDTH, alignSelf: "center", paddingHorizontal: SPACING.lg },
  invite: { borderRadius: RADIUS.xxl, overflow: "hidden", justifyContent: "center", minHeight: 174 },
  inviteWide: { minHeight: 224 },
  copyWide: { paddingLeft: 32 },
  titleWide: { fontSize: 32, letterSpacing: -1.2 },
  hintWide: { fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: 6 },
  halo: {
    position: "absolute", right: "-11%", top: "6%", width: "60%", aspectRatio: 1,
    borderRadius: 500, backgroundColor: "#FFF9E975", borderWidth: 1, borderColor: "#FFFFFFB0",
  },
  bag: { position: "absolute", right: "-1%", width: "46%", height: "98%", top: "1%" },
  inviteCopy: { width: "59%", paddingLeft: SPACING.lg, paddingVertical: SPACING.xl },
  inviteTitle: { fontFamily: FONTS.bold, fontSize: 23, letterSpacing: -0.9, color: COLORS.black },
  inviteHint: { color: "#674B36", fontSize: 13, lineHeight: 18, fontFamily: FONTS.medium, marginTop: 5 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm, marginTop: SPACING.md },
  search: {
    minHeight: 44, gap: 6, paddingHorizontal: 13, backgroundColor: COLORS.white,
    borderRadius: RADIUS.pill, flexDirection: "row", alignItems: "center", justifyContent: "center",
  },
  searchText: { color: COLORS.black, fontFamily: FONTS.bold, fontSize: 13 },
  photo: {
    width: 44, height: 44, backgroundColor: COLORS.primary, borderRadius: 22, alignItems: "center", justifyContent: "center",
  },
  sectionTitle: {
    marginTop: SPACING.xxl, marginBottom: SPACING.md, fontSize: 21,
    fontFamily: FONTS.bold, letterSpacing: -0.75, color: COLORS.black,
  },
  list: { rowGap: 10 },
  listWide: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 14 },
  card: {
    flexDirection: "row", alignItems: "center", backgroundColor: COLORS.white, borderRadius: RADIUS.xl,
    padding: SPACING.lg, gap: SPACING.md, borderWidth: 1, borderColor: "#F0E6DD",
    shadowColor: "#753503", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.04, shadowRadius: 8,
  },
  cardWide: { width: "49%", minHeight: 118, gap: SPACING.lg, padding: SPACING.xl },
  cardSmall: { padding: SPACING.md, gap: 10 },
  cardPressed: { backgroundColor: "#FFF2E2", opacity: 0.84 },
  info: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontFamily: FONTS.bold, letterSpacing: -0.4, color: COLORS.black },
  desc: { fontSize: 12.5, lineHeight: 18, color: "#605950", fontFamily: FONTS.medium, marginTop: 4 },
  offline: { fontSize: 12, color: "#685545", fontFamily: FONTS.medium, lineHeight: 18, marginTop: 16 },
  arrow: {
    width: 31, height: 31, borderRadius: 16, backgroundColor: "#FFF7EE", alignItems: "center", justifyContent: "center",
  },
  note: {
    marginTop: SPACING.xl, flexDirection: "row", gap: SPACING.md, alignItems: "center", padding: SPACING.lg,
    backgroundColor: "#FFF5E9", borderRadius: RADIUS.lg,
  },
  noteText: { flex: 1, fontSize: 12.5, color: "#70523D", lineHeight: 19, fontFamily: FONTS.medium },
});
