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
    <View style={styles.frame}>
      <View style={styles.bar}>
        <BackButton fallback={fallback} disabled={disabled} onPress={onBack} />
        <FadeIn style={styles.text} fromY={4} duration={190}>
          <Text style={styles.title} accessibilityRole="header">{children}</Text>
        </FadeIn>
        {action}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { backgroundColor: COLORS.warmWhite, borderBottomColor: COLORS.border, borderBottomWidth: StyleSheet.hairlineWidth },
  bar: { width: "100%", maxWidth: 760, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 10 },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: FONTS.bold, letterSpacing: -0.55, fontSize: 21, lineHeight: 28, color: COLORS.black },
});
