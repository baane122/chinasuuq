import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { MARKETPLACES } from "@/lib/marketplaces";
import { COLORS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { FadeIn } from "@/components/animations/FadeIn";

export function MarketStrip() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const reduced = usePrefersReduceMotion();
  return (
    <View style={styles.row}>
      {MARKETPLACES.map((store, i) => (
        <FadeIn key={store.id} style={styles.cell} delay={40 + 32 * i} fromY={7}>
          <Pressable accessibilityRole="button" accessibilityLabel={store.name}
            style={({ pressed }) => [styles.button, pressed && { opacity: 0.74 }, pressed && !reduced && styles.pressed]}
            onPress={() => {
              void Haptics.selectionAsync();
              router.push({ pathname: "/marketplace/[marketplace]", params: { marketplace: store.id } });
            }}>
            <Image source={store.icon} style={styles.logo} contentFit="contain" />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.name, store.id === "chinagoods" && width < 370 && { fontSize: 10, letterSpacing: -0.45 }]}>{store.name}</Text>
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
  logo: { width: "69%", maxWidth: 54, aspectRatio: 1, borderRadius: 13, backgroundColor: COLORS.white },
  name: { color: COLORS.black, fontSize: 11, letterSpacing: -0.3, fontFamily: FONTS.semibold },
});
