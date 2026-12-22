import { Text, TouchableOpacity, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { LayoutGrid } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import type { MarketId } from "@/lib/marketApi";

export const markets: MarketId[] = ["1688", "alibaba", "yiwugo", "chinagoods"];
export const names: Record<MarketId, string> = {
  "1688": "1688", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods",
};
const marks = {
  "1688": require("../../../assets/hargeisa/marketplaces-1688.webp"),
  yiwugo: require("../../../assets/hargeisa/marketplaces-yiwugo.webp"),
  chinagoods: require("../../../assets/hargeisa/marketplaces-chinagoods.webp"),
};

export type Selection = MarketId | "auto";
export function isMarket(value?: string): value is MarketId {
  return markets.some((id) => id === value);
}

export function MarketLogo({ market, size }: { market: MarketId; size: number }) {
  const box = { width: size, height: size, borderRadius: size * 0.27 };
  if (market !== "alibaba") return <Image source={marks[market]} style={box} contentFit="contain" />;
  return (
    <View style={[styles.alibaba, box]}>
      <Text allowFontScaling={false} style={[styles.mark, { fontSize: size * 0.65 }]}>A</Text>
    </View>
  );
}

export function MarketChoice({
  value, onChange, available = markets,
}: {
  value: Selection;
  onChange: (market: Selection) => void;
  available?: MarketId[];
}) {
  const { locale } = useI18n();
  const narrow = useWindowDimensions().width < 365;
  const options: Selection[] = ["auto", ...available];
  return (
    <View style={styles.markets}>
      {options.map((market) => (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ selected: value === market }}
          key={market}
          onPress={() => onChange(market)}
          style={[styles.choice, (market === "alibaba" || market === "chinagoods" || (market === "auto" && locale === "so")) && styles.wide, market === value && styles.selected]}
          activeOpacity={0.72}
        >
          {market === "auto" ? <LayoutGrid size={23} color="#AD4204" /> : <MarketLogo market={market} size={24} />}
          <Text style={[styles.name, narrow && styles.small]} adjustsFontSizeToFit numberOfLines={1} minimumFontScale={0.8}>
            {market === "auto" ? locale === "so" ? "Dhammaan" : "All" : names[market]}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  alibaba: { backgroundColor: "#FF680C", alignItems: "center", justifyContent: "center" },
  mark: { color: COLORS.white, fontWeight: "800", fontStyle: "italic" },
  markets: { flexDirection: "row", marginHorizontal: -5, gap: 2 },
  choice: {
    flex: 1, minWidth: 0, paddingVertical: 9, maxWidth: 130, alignItems: "center",
    borderRadius: 15, gap: 7, borderWidth: 1, borderColor: "transparent",
  },
  wide: { flex: 1.28 },
  small: { fontSize: 9.5 },
  selected: { backgroundColor: "#FFEFD9", borderColor: "#FFC594" },
  name: { color: "#2B2119", fontFamily: FONTS.semibold, fontSize: 10.5, letterSpacing: -0.2 },
});
