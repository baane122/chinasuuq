import { GlassPressable } from "@/components/ui/Glass";
import { StyleSheet } from "react-native";
import { ArrowLeft } from "lucide-react-native";
import { useRouter, type Href } from "expo-router";
import { COLORS, RADIUS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";

/** A direct app link may have no previous screen in its navigation stack. */
export function BackButton({ fallback = "/(tabs)/home", disabled = false, onPress }: {
  fallback?: Href;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const router = useRouter();
  const { t } = useI18n();
  return (
    <GlassPressable accessibilityRole="button" accessibilityLabel={t("common.back")}
      disabled={disabled} accessibilityState={{ disabled }}
      onPress={onPress ?? (() => router.canGoBack() ? router.back() : router.replace(fallback))}
      style={({ pressed }) => [styles.button, pressed && styles.pressed, disabled && styles.disabled]}>
      <ArrowLeft size={21} color={COLORS.black} />
    </GlassPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44, height: 44, flexShrink: 0, borderRadius: RADIUS.pill, alignItems: "center",
    justifyContent: "center", borderColor: COLORS.border, borderWidth: 1, backgroundColor: COLORS.white,
  },
  pressed: { backgroundColor: COLORS.softOrange, borderColor: COLORS.primaryLight },
  disabled: { opacity: 0.5 },
});
