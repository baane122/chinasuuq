import { type ComponentRef, useEffect, useRef } from "react";
import { ScrollView, Text, StyleSheet, View } from "react-native";
import { GlassPressable } from "@/components/ui/Glass";
import { Image } from "expo-image";
import { LayoutGrid } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { MARKET_IDS, MARKET_NAMES, type MarketId } from "@/lib/marketApi";
export { isMarket } from "@/lib/marketApi";

export const markets: MarketId[] = [...MARKET_IDS];
export const names = MARKET_NAMES;
const marks = {
  "1688": require("../../../assets/hargeisa/marketplaces-1688.webp"),
  yiwugo: require("../../../assets/hargeisa/marketplaces-yiwugo.webp"),
  chinagoods: require("../../../assets/hargeisa/marketplaces-chinagoods.webp"),
};

export type Selection = MarketId | "auto";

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
  const rail = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef(new Map<Selection, number>());
  const options: Selection[] = ["auto", ...available];
  useEffect(() => {
    rail.current?.scrollTo({ x: positions.current.get(value) ?? 0, animated: false });
  }, [value]);
  return (
    <ScrollView
      ref={rail}
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      style={styles.rail}
      contentContainerStyle={styles.markets}
    >
      {options.map((market) => {
        const label = market === "auto" ? locale === "so" ? "Dhammaan" : "All markets" : names[market];
        const selected = value === market;
        return (
          <View
            style={styles.slot}
            key={market}
            onLayout={({ nativeEvent }) => {
              // A marketplace shortcut may open on the last chip, offscreen.
              const x = Math.max(0, nativeEvent.layout.x - 16);
              positions.current.set(market, x);
              if (selected) rail.current?.scrollTo({ x, animated: false });
            }}
          >
            <GlassPressable
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => onChange(market)}
              style={[styles.choice, selected && styles.selected]}
              tone={selected ? "peach" : "clear"}
            >
              {market === "auto" ? <LayoutGrid size={22} color={COLORS.primaryDark} /> : <MarketLogo market={market} size={22} />}
              <Text style={[styles.name, selected && styles.highlight]}>{market === "auto" && locale === "en" ? "All" : label}</Text>
            </GlassPressable>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  alibaba: { backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  mark: { color: COLORS.white, fontWeight: "800", fontStyle: "italic" },
  rail: { flexGrow: 0, marginHorizontal: -16 },
  markets: { paddingHorizontal: 16, paddingVertical: 5, gap: 6, minWidth: "100%" },
  slot: { flexGrow: 1, minWidth: 44 },
  choice: {
    paddingVertical: 7, paddingHorizontal: 5, alignItems: "center", justifyContent: "center",
    borderRadius: 17, gap: 4, borderWidth: 1, borderColor: COLORS.border,
    shadowOpacity: 0.05, elevation: 1,
  },
  selected: { borderColor: COLORS.primary },
  name: { color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 11.5, letterSpacing: -0.25 },
  highlight: { color: COLORS.primaryDark, fontFamily: FONTS.bold },
});
