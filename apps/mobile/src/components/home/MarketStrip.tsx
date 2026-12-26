import { GlassPressable } from "@/components/ui/Glass";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ChevronRight } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { markets, MarketLogo, names } from "./SearchMarkets";
import { COLORS, FONTS } from "@/lib/theme";
import { FadeIn } from "@/components/animations/FadeIn";

interface MarketStripProps {
  inline?: boolean;
  onSelect?: (market: (typeof markets)[number]) => void;
}

export function MarketStrip({ inline = false, onSelect }: MarketStripProps = {}) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 356;
  const size = inline ? 38 : compact ? 32 : Math.min(44, Math.round(width * 0.103));
  return (
    <View style={[styles.row, inline && styles.rowWide]}>
      {markets.map((market, i) => (
        <FadeIn key={market} style={styles.cell} delay={40 + 32 * i} fromY={7}>
          <GlassPressable accessibilityRole="button" accessibilityLabel={names[market]}
            style={[styles.button, compact && styles.compact, inline && styles.inline]}
            onPress={() => {
              void Haptics.selectionAsync();
              if (onSelect) onSelect(market);
              else router.push({ pathname: "/search", params: { marketplace: market } });
            }}>
            <MarketLogo market={market} size={size} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
              style={[styles.name, compact && styles.smallName, inline && styles.inlineName]}>{names[market]}</Text>
            {inline && width >= 780 && fontScale <= 1.1 && <ChevronRight size={16} color={COLORS.textMuted} />}
          </GlassPressable>
        </FadeIn>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingHorizontal: 16, gap: 7, width: "100%" },
  rowWide: { gap: 12 },
  cell: { flex: 1, minWidth: 0 },
  button: { alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 11, borderRadius: 18 },
  compact: { gap: 5, paddingVertical: 9 },
  inline: { flexDirection: "row", paddingHorizontal: 12, paddingVertical: 14, gap: 8 },
  name: { color: COLORS.black, fontSize: 11, letterSpacing: -0.35, fontFamily: FONTS.semibold },
  smallName: { fontSize: 10, letterSpacing: -0.45 },
  inlineName: { flex: 1, fontSize: 13 },
});
