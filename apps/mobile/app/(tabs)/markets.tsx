import { useCallback, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ShoppingCart, Languages, ArrowUpRight, ArrowRight, Search } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { FadeIn } from "@/components/animations/FadeIn";
import { MARKETPLACES, getRecentlyVisited, type MarketplaceId } from "@/lib/marketplaces";
import { ShopByCategory } from "@/components/home/ShopByCategory";
import { useCartStore } from "@/store/cart";

const specialties: Record<MarketplaceId, [string, string]> = {
  "1688": ["Factory prices for bulk orders", "Qiimo warshadeed oo jumlo ah"],
  taobao: ["Fashion, beauty and electronics", "Dharka, quruxda iyo elektaroonigga"],
  yiwugo: ["Small goods from Yiwu stalls", "Alaab yaryar oo laga helo Yiwu"],
  chinagoods: ["Homeware and shop supplies", "Agabka guriga iyo dukaanka"],
  dollarstore: ["Everyday items for resale", "Alaabta maalinlaha ah ee iibka"],
};

export default function MarketsTab() {
  const { locale, setLocale, t } = useI18n();
  const so = locale === "so";
  const router = useRouter();
  const count = useCartStore((s) => s.items.reduce((sum, item) => sum + item.quantity, 0));
  const [last, setLast] = useState<MarketplaceId>();
  useFocusEffect(useCallback(() => {
    let active = true;
    void getRecentlyVisited().then(([store]) => { if (active) setLast(store?.id); });
    return () => { active = false; };
  }, []));

  return (
    <ErrorBoundary>
      <SafeAreaView style={styles.page} edges={["top"]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.heading}>{t("nav.markets")}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={so ? "U beddel Ingiriisi" : "Switch to Somali"}
            style={styles.tool} onPress={() => { void Haptics.selectionAsync(); void setLocale(so ? "en" : "so"); }}>
            <Languages size={18} color={COLORS.black} /><Text style={styles.code}>{so ? "SO" : "EN"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("nav.cart") + " " + count} style={styles.tool} onPress={() => router.push("/cart")}>
            <ShoppingCart size={19} color={COLORS.black} />
            {count > 0 && <Text style={styles.count}>{count > 99 ? "99+" : count}</Text>}
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
          <FadeIn>
            <Pressable accessibilityRole="button" style={styles.feature} onPress={() => router.push("/search")}>
              <Image source={require("../../assets/hero/boutique.webp")} style={StyleSheet.absoluteFill} contentFit="cover" />
              <LinearGradient colors={["rgba(17,17,17,0.88)", "rgba(17,17,17,0.12)"]} start={{x: 0,y: 0.7}} end={{x: 1,y: 0.15}} style={StyleSheet.absoluteFill} />
              <Text style={styles.featureTitle}>{so ? "Maxaad raadinaysaa?" : "What are you looking for?"}</Text>
              <View style={styles.search}><Search color={COLORS.black} size={16} />
                <Text style={styles.searchText}>{so ? "Raadi alaab" : "Search products"}</Text>
              </View>
            </Pressable>
          </FadeIn>
          <Text accessibilityRole="header" style={styles.section}>{so ? "Dooro suuqa" : "Shop by marketplace"}</Text>
          {MARKETPLACES.map((store, index) => (
            <FadeIn key={store.id} delay={50 + index * 35}>
              <Pressable accessibilityRole="button" style={({pressed}) => [styles.row, pressed && styles.pressed]}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push({pathname: "/marketplace/[marketplace]", params: {marketplace: store.id}});
                }}>
                <Image source={store.icon} style={styles.logo} contentFit="contain" />
                <View style={styles.info}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name}>{store.name}</Text>
                    {last === store.id && <Text style={styles.recent}>{so ? "Ugu dambeeyay" : "Last visited"}</Text>}
                  </View>
                  <Text style={styles.desc}>{specialties[store.id][so ? 1 : 0]}</Text>
                </View>
                <ArrowUpRight size={19} strokeWidth={1.8} color={COLORS.gray600} />
              </Pressable>
            </FadeIn>
          ))}
          <View style={styles.categories}>
            <Text accessibilityRole="header" style={[styles.section, styles.categoryTitle]}>
              {so ? "Qaybaha 1688" : "Shop 1688 by category"}
            </Text>
            <ShopByCategory />
          </View>
          <Pressable style={styles.delivery} accessibilityRole="button" onPress={() => router.push("/profile/shipping-info")}>
            <Image source={require("../../assets/icons/delivery.webp")} style={{ width: 38, height: 38 }} contentFit="contain" />
            <Text style={[styles.searchText, styles.info]}>{so ? "Rarista iyo gaarsiinta" : "Shipping & delivery"}</Text>
            <ArrowRight size={17} color={COLORS.black} />
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: { width: "100%", maxWidth: 720, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, padding: 16, paddingTop: 12 },
  heading: { flex: 1, fontSize: 30, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -1.2 },
  tool: { minWidth: 44, height: 44, paddingHorizontal: 10, borderRadius: 22, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  code: { fontFamily: FONTS.semibold, fontSize: 12, color: COLORS.gray700 },
  count: { position: "absolute", right: -4, top: -4, borderRadius: 10, paddingVertical: 2, paddingHorizontal: 5, color: COLORS.black, backgroundColor: COLORS.primary, fontFamily: FONTS.bold, fontSize: 11 },
  scroll: { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 16, paddingBottom: 32 },
  feature: { minHeight: 154, justifyContent: "center", padding: 20, gap: 14, overflow: "hidden", borderRadius: 20, backgroundColor: COLORS.darkSurface },
  featureTitle: { maxWidth: 205, fontFamily: FONTS.bold, fontSize: 25, lineHeight: 29, color: COLORS.white, letterSpacing: -0.9 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 42, alignSelf: "flex-start", backgroundColor: COLORS.white, borderRadius: 23, paddingHorizontal: 16 },
  searchText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
  section: { marginTop: 22, marginBottom: 5, fontSize: 18, letterSpacing: -0.55, fontFamily: FONTS.bold, color: COLORS.black },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 76, paddingVertical: 13, paddingHorizontal: 3, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: COLORS.border },
  pressed: { backgroundColor: COLORS.softOrange },
  logo: { width: 46, height: 46, borderRadius: 12, backgroundColor: COLORS.white },
  info: { flex: 1, gap: 3 },
  nameRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  name: { fontSize: 16, fontFamily: FONTS.bold, letterSpacing: -0.4, color: COLORS.black },
  recent: { fontSize: 10, fontFamily: FONTS.semibold, color: COLORS.gray700, backgroundColor: COLORS.softOrange, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 },
  desc: { fontSize: 13, lineHeight: 18, color: COLORS.gray600, fontFamily: FONTS.regular },
  categories: { marginHorizontal: -16, marginBottom: 8 },
  categoryTitle: { marginHorizontal: 16, marginBottom: 16 },
  delivery: { marginTop: 16, padding: 16, flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: COLORS.softOrange, borderRadius: 15 },
});
