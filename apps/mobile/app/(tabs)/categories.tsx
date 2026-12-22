import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChevronRight, Package, Search } from "lucide-react-native";
import { getProducts } from "@/db";
import type { Product } from "@/types";
import { categoryLabel, type BrowseCategory } from "@/api/categories";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { categoryIllustration } from "@/components/home/categoryIllustration";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS, RADIUS, SPACING } from "@/lib/theme";

const sources = [
  { id: "1688", name: "1688", image: require("../../assets/hargeisa/marketplaces-1688.webp") },
  { id: "alibaba", name: "Alibaba.com", image: null },
  { id: "yiwugo", name: "Yiwugo", image: require("../../assets/hargeisa/marketplaces-yiwugo.webp") },
  { id: "chinagoods", name: "Chinagoods", image: require("../../assets/hargeisa/marketplaces-chinagoods.webp") },
] as const;

function CategoryArt({ category }: { category: BrowseCategory }) {
  const [failed, setFailed] = useState<string | null>(null);
  const icon = category.icon?.trim();
  const image = (icon?.startsWith("https://") ? icon : category.imageUrl)?.trim();
  const source = image && image !== failed && image.startsWith("https://")
    ? { uri: image } : categoryIllustration(category);

  if (source) {
    return <Image source={source} style={styles.art} contentFit="contain"
      cachePolicy="memory-disk" onError={() => setFailed(image ?? null)} />;
  }
  return icon && !icon.includes("://") ? (
    <Text numberOfLines={1} style={styles.glyph}>{icon}</Text>
  ) : (
    <Package color={COLORS.primaryDark} size={36} strokeWidth={1.5} />
  );
}

export default function CategoriesScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  const so = locale === "so";
  const { width } = useWindowDimensions();
  const [products, setProducts] = useState<Product[] | null>(null);
  const browse = useBrowseCategories(products ?? []);
  const columns = width >= 740 ? "23.5%" : width >= 520 ? "32%" : "48.5%";

  useFocusEffect(useCallback(() => {
    let active = true;
    getProducts().then((items) => {
      if (active) setProducts(items);
    }).catch(() => {
      if (active) setProducts([]);
    });
    return () => { active = false; };
  }, []));

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>{so ? "Qaybaha" : "Categories"}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={so ? "Raadi" : "Search"}
            style={styles.search} onPress={() => router.push("/search")}>
            <Search size={21} color={COLORS.black} />
          </TouchableOpacity>
        </View>
        <Text accessibilityRole="header" style={styles.subtitle}>{so ? "Suuq ka iibso" : "Shop a market"}</Text>
        <View style={styles.grid}>
          {sources.map(({ id, name, image }) => (
            <TouchableOpacity key={id} accessibilityRole="button" activeOpacity={0.75}
              style={[styles.market, { width: width >= 680 ? "23.5%" : "48.5%" }]}
              onPress={() => router.push({ pathname: "/search", params: { marketplace: id } })}>
              {image ? (
                <Image source={image} style={styles.logo} contentFit="contain" />
              ) : (
                <View style={[styles.logo, styles.alibaba]}>
                  <Text accessible={false} style={styles.letter}>A</Text>
                </View>
              )}
              <Text style={styles.marketName} numberOfLines={1} adjustsFontSizeToFit>{name}</Text>
              <ChevronRight size={15} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
        <View style={[styles.heading, styles.categoryHeading]}>
          <Text accessibilityRole="header" style={styles.subtitle}>{so ? "Qaybaha oo dhan" : "All categories"}</Text>
          <TouchableOpacity style={styles.all} accessibilityRole="button" onPress={() => router.push("/search")}>
            <Text style={styles.allLabel}>{so ? "Dhammaan" : "All products"}</Text>
            <ChevronRight size={14} color={COLORS.primaryDark} />
          </TouchableOpacity>
        </View>
        {browse.source === "loading" || !products ? (
          <ActivityIndicator style={styles.loading} color={COLORS.primary} />
        ) : browse.categories.length === 0 ? (
          <Text style={styles.empty}>
            {so ? "Qaybo lama helin. Isku day raadinta." : "No categories available. Try searching instead."}
          </Text>
        ) : (
          <View style={styles.grid}>
            {browse.categories.map((category) => (
              <TouchableOpacity key={category.id} accessibilityRole="button" activeOpacity={0.77}
                style={[styles.tile, { width: columns }]}
                onPress={() => router.push({ pathname: "/search", params: { category: category.id } })}>
                <View style={styles.sun} />
                <View style={styles.picture}><CategoryArt category={category} /></View>
                <Text style={styles.tileLabel} numberOfLines={2}>{categoryLabel(category, locale)}</Text>
                <Text style={styles.count}>
                  {category.count} {so ? "badeeco" : category.count === 1 ? "product" : "products"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  page: { paddingHorizontal: SPACING.lg, paddingTop: 10, paddingBottom: 36, width: "100%", maxWidth: 980, alignSelf: "center" },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 16 },
  title: { flexShrink: 1, fontSize: 27, letterSpacing: -1, fontFamily: FONTS.bold, color: COLORS.black },
  subtitle: { flexShrink: 1, fontSize: 19, letterSpacing: -0.65, fontFamily: FONTS.bold, color: COLORS.black },
  search: { height: 44, width: 44, alignItems: "center", justifyContent: "center", borderRadius: 22,
    backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 11, marginTop: 12 },
  market: { minHeight: 62, flexDirection: "row", alignItems: "center", paddingHorizontal: 9, gap: 7,
    borderRadius: RADIUS.lg, backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1 },
  logo: { width: 32, height: 32, borderRadius: 9 },
  alibaba: { alignItems: "center", justifyContent: "center", backgroundColor: COLORS.primary },
  letter: { fontSize: 23, fontStyle: "italic", fontWeight: "800", color: COLORS.white },
  marketName: { flex: 1, color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 13, letterSpacing: -0.35 },
  categoryHeading: { marginTop: 17, marginBottom: -6 },
  all: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 44, gap: 2 },
  allLabel: { color: COLORS.primaryDark, fontFamily: FONTS.semibold, fontSize: 12 },
  tile: { minHeight: 153, overflow: "hidden", backgroundColor: COLORS.white, borderColor: COLORS.border,
    borderWidth: 1, borderRadius: RADIUS.xl, padding: SPACING.md },
  sun: { width: 135, height: 135, borderRadius: 68, backgroundColor: COLORS.softOrange,
    position: "absolute", top: -53, right: -23 },
  picture: { alignItems: "center", justifyContent: "center", alignSelf: "flex-end", width: 84, height: 84 },
  art: { height: "100%", width: "100%", borderRadius: RADIUS.lg },
  glyph: { fontSize: 37, color: COLORS.primaryDark },
  tileLabel: { fontFamily: FONTS.bold, fontSize: 15, letterSpacing: -0.45, color: COLORS.black, marginTop: 6 },
  count: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textMuted, marginTop: 3 },
  loading: { marginTop: 32 },
  empty: { marginTop: 28, color: COLORS.textSecondary, fontFamily: FONTS.medium, textAlign: "center" },
});
