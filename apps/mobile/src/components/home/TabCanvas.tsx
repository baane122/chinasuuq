import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowRight, Sparkle } from "lucide-react-native";
import { COLORS, FONTS, RADIUS, SPACING } from "@/lib/theme";
import { GlassPressable } from "@/components/ui/Glass";
import { FadeIn } from "@/components/animations/FadeIn";

/** The campaign art, header, and shopping grids share these outer edges. */
export const SHOP_WIDTH = 910;

export function TabWash({ white = false }: { white?: boolean }) {
  return <LinearGradient
    pointerEvents="none"
    colors={["#FFF0DE", "#FFF7EE", white ? COLORS.white : COLORS.warmWhite]}
    style={styles.wash}
  />;
}

interface PromptProps {
  image: number;
  title: string;
  subtitle: string;
  actionLabel: string;
  onAction: () => void;
}

/** Basket and order prompts share the same art direction. Their actions are
 * supplied by the screen so authentication and checkout stay independent. */
export function ShoppingPrompt({ image, title, subtitle, actionLabel, onAction }: PromptProps) {
  const { width, height } = useWindowDimensions();
  const compact = height < 650;
  const size = Math.round(Math.max(88, Math.min(width * 0.38, height * 0.2, 180)));
  return (
    <View style={styles.prompt}>
      <FadeIn fromY={8} duration={310}>
        <View pointerEvents="none" accessible={false} style={[styles.art, { width: size, height: size }]}>
          <LinearGradient
            colors={["#FFE0B9", "#FFF2DF", "#FFF9F000"]}
            start={{ x: 0.3, y: 0 }} end={{ x: 0.7, y: 1 }}
            style={styles.halo}
          />
          <View style={styles.orbit} />
          <Sparkle color={COLORS.primary} fill={COLORS.primary} size={size * 0.13} style={styles.star} />
          <Sparkle color="#FFBA72" fill="#FFBA72" size={size * 0.09} style={styles.starSmall} />
          <Image accessible={false} source={image} style={styles.picture} contentFit="contain" />
        </View>
      </FadeIn>
      <Text accessibilityRole="header" style={[styles.title, compact && styles.compactTitle]}>{title}</Text>
      <Text style={[styles.subtitle, compact && styles.compactCopy]}>{subtitle}</Text>
      <GlassPressable tone="primary" style={styles.action} onPress={onAction}>
        <Text style={styles.actionText}>{actionLabel}</Text>
        <ArrowRight size={18} color={COLORS.black} strokeWidth={2.2} />
      </GlassPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wash: { position: "absolute", top: 0, left: 0, right: 0, height: 290 },
  prompt: { alignItems: "center", alignSelf: "center", width: "100%", maxWidth: 430, paddingHorizontal: SPACING.lg },
  art: { alignItems: "center", justifyContent: "center", marginBottom: 15 },
  halo: { position: "absolute", width: "97%", height: "97%", borderRadius: RADIUS.pill },
  orbit: {
    position: "absolute", width: "136%", height: "56%", borderRadius: RADIUS.pill,
    borderWidth: 1, borderColor: "#FFD7AE", transform: [{ rotate: "-21deg" }],
  },
  star: { position: "absolute", top: "9%", right: "0%" },
  starSmall: { position: "absolute", bottom: "13%", left: "-4%" },
  picture: { width: "95%", height: "95%" },
  title: { fontFamily: FONTS.bold, fontSize: 23, letterSpacing: -0.8, textAlign: "center", color: COLORS.black },
  compactTitle: { fontSize: 18, letterSpacing: -0.55 },
  subtitle: {
    fontFamily: FONTS.regular, textAlign: "center", fontSize: 15, lineHeight: 22, color: COLORS.textSecondary,
    maxWidth: 320, marginTop: 7, marginBottom: 22,
  },
  compactCopy: { fontSize: 14, lineHeight: 20, marginBottom: 17 },
  action: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
    minHeight: 50, minWidth: 142, maxWidth: "100%", paddingHorizontal: 23, paddingVertical: 10, borderRadius: RADIUS.pill,
  },
  actionText: { flexShrink: 1, textAlign: "center", fontSize: 15, fontFamily: FONTS.bold, color: COLORS.black },
});
