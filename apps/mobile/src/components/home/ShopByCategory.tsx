import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";


// Bundled category artwork stays available offline.
const CATEGORY_ICONS: Record<string, number> = {
  home: require("../../../assets/icons/home.webp"),
  fashion: require("../../../assets/icons/fashion.webp"),
  electronics: require("../../../assets/icons/electronics.webp"),
  baby: require("../../../assets/icons/baby.webp"),
  hardware: require("../../../assets/icons/hardware.webp"),
  beauty: require("../../../assets/icons/beauty.webp"),
  packaging: require("../../../assets/icons/packaging.webp"),
  shoes: require("../../../assets/icons/shoes.webp"),
  automotive: require("../../../assets/icons/automotive.webp"),
  machinery: require("../../../assets/icons/machinery.webp"),
  construction: require("../../../assets/icons/construction.webp"),
  business: require("../../../assets/icons/business.webp"),
};

// Icon-driven categories. Each opens a real 1688 keyword search inside
// the marketplace browser (browse-first, never fabricated products).
const CATEGORIES = [
  { id: "home", en: "Home", so: "Guriga", q: "home goods" },
  { id: "fashion", en: "Fashion", so: "Dhar", q: "clothing" },
  { id: "electronics", en: "Electronics", so: "Elektronik", q: "electronics" },
  { id: "baby", en: "Baby", so: "Dhallaanka", q: "baby products" },
  { id: "hardware", en: "Hardware", so: "Qalab", q: "tools" },
  { id: "beauty", en: "Beauty", so: "Quruxda", q: "beauty" },
  { id: "packaging", en: "Packaging", so: "Baakad", q: "packaging" },
  { id: "shoes", en: "Shoes & Bags", so: "Kabaha", q: "shoes bags" },
  { id: "automotive", en: "Auto parts", so: "Baabuur", q: "auto parts" },
  { id: "machinery", en: "Machinery", so: "Mashiinno", q: "machinery" },
  { id: "construction", en: "Building", so: "Dhismaha", q: "building materials" },
  { id: "business", en: "Office", so: "Xafiiska", q: "office supplies" },
];

export function ShopByCategory() {
  const { locale } = useI18n();
  const router = useRouter();

  const open = (q: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    router.push({ pathname: "/marketplace/[marketplace]", params: { marketplace: "1688", q } });
  };

  return (
    <View style={styles.grid}>
      {CATEGORIES.map((c) => (
        <TouchableOpacity accessibilityRole="button"
          key={c.id}
          style={styles.cell}
          activeOpacity={0.7}
          onPress={() => open(c.q)}
        >
          <View style={styles.tile}>
            <Image
              source={CATEGORY_ICONS[c.id]}
              style={styles.categoryImg}
              contentFit="contain"
              transition={100}
            />
          </View>
          <Text style={styles.label} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {locale === "en" ? c.en : c.so}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: SPACING.lg,
    rowGap: SPACING.md,
  },
  cell: {
    width: "25%",
    alignItems: "center",
    gap: 6,
  },
  tile: {
    width: "85%", maxWidth: 76, aspectRatio: 1.1,
    backgroundColor: COLORS.softOrange, overflow: "hidden",
    borderRadius: RADIUS.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryImg: { width: "80%", height: "80%" },
  label: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    textAlign: "center",
  },
});
