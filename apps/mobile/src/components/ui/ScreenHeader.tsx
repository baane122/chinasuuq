import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import type { Href } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { BackButton } from "./BackButton";
import { FadeIn } from "@/components/animations/FadeIn";
import { COLORS, FONTS } from "@/lib/theme";

export function ScreenHeader({ children, fallback = "/(tabs)/account", action, disabled, onBack }: {
  children: ReactNode; fallback?: Href; action?: ReactNode; disabled?: boolean; onBack?: () => void;
}) {
  return (
    <LinearGradient colors={["#FFF2E4", COLORS.warmWhite]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.8 }} style={styles.frame}>
      <View style={styles.bar}>
        <BackButton fallback={fallback} disabled={disabled} onPress={onBack} />
        <FadeIn style={styles.text} fromY={4} duration={190}>
          <Text style={styles.title} accessibilityRole="header">{children}</Text>
        </FadeIn>
        {action}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  frame: { backgroundColor: COLORS.warmWhite, borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { width: "100%", maxWidth: 760, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONTS.bold, letterSpacing: -0.55, fontSize: 22, lineHeight: 28, color: COLORS.black },
});
