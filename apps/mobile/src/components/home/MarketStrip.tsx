import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { markets, MarketLogo, names } from "./SearchMarkets";
import { COLORS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { FadeIn } from "@/components/animations/FadeIn";

export function MarketStrip() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const reduced = usePrefersReduceMotion();
  return (
    <View style={styles.row}>
      {markets.map((market, i) => (
        <FadeIn key={market} style={styles.cell} delay={40 + 32 * i} fromY={7}>
          <Pressable accessibilityRole="button" accessibilityLabel={names[market]}
            style={({ pressed }) => [styles.button, pressed && { opacity: 0.74 }, pressed && !reduced && styles.pressed]}
            onPress={() => {
              void Haptics.selectionAsync();
              router.push({ pathname: "/marketplace/[marketplace]", params: { marketplace: market } });
            }}>
            <MarketLogo market={market} size={Math.min(54, Math.round(width * .134))} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.name, market === "chinagoods" && width < 370 && { fontSize: 10, letterSpacing: -0.45 }]}>{names[market]}</Text>
          </Pressable>
        </FadeIn>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingHorizontal: 8, width: "100%", maxWidth: 640, alignSelf: "center" },
  cell: { flex: 1, minWidth: 0 },
  button: { alignItems: "center", gap: 8, paddingVertical: 4 },
  pressed: { transform: [{ scale: 0.95 }] },
  name: { color: COLORS.black, fontSize: 11, letterSpacing: -0.3, fontFamily: FONTS.semibold },
});
