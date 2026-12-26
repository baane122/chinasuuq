import { useDockInset } from "@/components/ui/dockMetrics";
import { SHOP_WIDTH, TabWash } from "@/components/home/TabCanvas";
import { FadeIn } from "@/components/animations/FadeIn";
import { GlassPressable } from "@/components/ui/Glass";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChevronRight, Package, Search } from "lucide-react-native";
import { markets, names, MarketLogo } from "@/components/home/SearchMarkets";
import { getProducts } from "@/db";
import type { Product } from "@/types";
import { categoryLabel, type BrowseCategory } from "@/api/categories";
import { useBrowseCategories } from "@/components/home/useBrowseCategories";
import { categoryIllustration } from "@/components/home/categoryIllustration";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS, RADIUS, SPACING } from "@/lib/theme";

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
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 376 || (width >= 680 && width < 760) || fontScale > 1.1;
  const dockInset = useDockInset();
  const wide = width >= 740;
  const artSize = wide ? 105 : width < 355 ? 76 : 88;
  const [products, setProducts] = useState<Product[] | null>(null);
  const browse = useBrowseCategories(products ?? []);
  const examplesOnly = products?.length === 0;
  const columns = wide ? "23.5%" : width >= 520 ? "32%" : "48.5%";
  // Keep a partial final row aligned with the grid above it.
  const gap = wide || width >= 520 ? "2%" : "3%";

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
      <TabWash />
      <ScrollView contentContainerStyle={[styles.page, { paddingBottom: dockInset + 16 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>{so ? "Qaybaha" : "Categories"}</Text>
          <GlassPressable accessibilityRole="button" accessibilityLabel={so ? "Raadi" : "Search"}
            style={styles.search} onPress={() => router.push("/search")}>
            <Search size={21} color={COLORS.black} />
          </GlassPressable>
        </View>
        <Text accessibilityRole="header" style={styles.subtitle}>{so ? "Suuq ka iibso" : "Shop a market"}</Text>
        <FadeIn style={[styles.grid, { columnGap: width >= 680 ? "2%" : "3%" }]} fromY={6}>
          {markets.map((id) => (
            <GlassPressable key={id} accessibilityRole="button" accessibilityLabel={names[id]}
              style={[styles.market, { width: width >= 680 ? "23.5%" : "48.5%" }]}
              onPress={() => router.push({ pathname: "/search", params: { marketplace: id } })}>
              <MarketLogo market={id} size={compact ? 27 : 32} />
              <Text style={[styles.marketName, compact && { fontSize: 12 }]} numberOfLines={1} adjustsFontSizeToFit>{names[id]}</Text>
              {!compact && <ChevronRight size={15} color={COLORS.textMuted} />}
            </GlassPressable>
          ))}
        </FadeIn>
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
          <FadeIn style={[styles.grid, { columnGap: gap }]} delay={65} fromY={12}>
            {browse.categories.map((category) => (
              <Pressable key={category.id} accessibilityRole="button"
                style={({ pressed }) => [styles.tile, { width: columns }, pressed && styles.pressed]}
                onPress={() => router.push({ pathname: "/search", params: { category: category.id } })}>
                <View style={styles.artBox}>
                  <View style={[styles.sun, { width: artSize * 1.75, height: artSize * 1.75 }]} />
                  <View style={{ width: artSize, height: artSize }}>
                    <CategoryArt category={category} />
                  </View>
                </View>
                <Text style={styles.tileLabel}>{categoryLabel(category, locale)}</Text>
                <View style={styles.tileFoot}>
                  <Text style={styles.count}>
                    {category.count} {examplesOnly ? so ? "tusaale" : category.count === 1 ? "idea" : "ideas" : so ? "badeeco" : category.count === 1 ? "product" : "products"}
                  </Text>
                  <ChevronRight size={15} color={COLORS.textMuted} />
                </View>
              </Pressable>
            ))}
          </FadeIn>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  page: { paddingHorizontal: SPACING.lg, paddingTop: 10, width: "100%", maxWidth: SHOP_WIDTH, alignSelf: "center" },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 16 },
  title: { flexShrink: 1, fontSize: 27, letterSpacing: -1, fontFamily: FONTS.bold, color: COLORS.black },
  subtitle: { flexShrink: 1, fontSize: 19, letterSpacing: -0.65, fontFamily: FONTS.bold, color: COLORS.black },
  search: { height: 44, width: 44, alignItems: "center", justifyContent: "center", borderRadius: 22,
    backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 12, marginTop: 12 },
  market: { minHeight: 62, flexDirection: "row", alignItems: "center", paddingHorizontal: 9, gap: 7,
    borderRadius: 18 },
  marketName: { flex: 1, color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 13, letterSpacing: -0.35 },
  categoryHeading: { marginTop: 17, marginBottom: -6 },
  all: { flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 44, gap: 2 },
  allLabel: { color: COLORS.primaryDark, fontFamily: FONTS.semibold, fontSize: 12 },
  pressed: { opacity: 0.8, backgroundColor: COLORS.softOrange },
  tile: { overflow: "hidden", backgroundColor: COLORS.white, borderColor: COLORS.border,
    borderWidth: 1, borderRadius: RADIUS.xl, padding: SPACING.md, paddingTop: 0 },
  artBox: { alignItems: "center", justifyContent: "center", paddingTop: 9 },
  sun: { borderRadius: RADIUS.pill, backgroundColor: COLORS.softOrange, position: "absolute", bottom: "10%" },
  tileFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 4, marginTop: "auto" },
  art: { height: "100%", width: "100%", borderRadius: RADIUS.lg },
  glyph: { fontSize: 37, color: COLORS.primaryDark },
  tileLabel: { fontFamily: FONTS.bold, fontSize: 15, letterSpacing: -0.45, color: COLORS.black, marginTop: 6 },
  count: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.textMuted, flexShrink: 1 },
  loading: { marginTop: 32 },
  empty: { marginTop: 28, color: COLORS.textSecondary, fontFamily: FONTS.medium, textAlign: "center" },
});
