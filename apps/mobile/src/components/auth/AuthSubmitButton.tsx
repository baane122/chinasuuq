import { GlassFace } from "@/components/ui/Glass";
import { type ReactNode } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowRight } from "lucide-react-native";
import { useSpringPress } from "@/components/auth/AuthMotion";
import { FONTS, RADIUS, SPACING } from "@/lib/theme";

interface AuthSubmitButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The single primary action on an auth screen. While loading (or disabled)
 * the button cannot fire a second submit: onPress is guarded twice (prop
 * `disabled` plus an internal busy check) so slow taps cannot double-send.
 */
export function AuthSubmitButton({
  label,
  onPress,
  loading,
  disabled,
  icon,
  style,
}: AuthSubmitButtonProps) {
  const busy = !!loading || !!disabled;
  const press = useSpringPress();
  return (
    <Animated.View style={press.style}>
      <TouchableOpacity
        style={[styles.button, busy && styles.buttonDim, style]}
        onPressIn={press.onIn}
        onPressOut={press.onOut}
        onPress={() => {
          if (busy) return;
          onPress();
        }}
        disabled={busy}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: busy, busy: !!loading }}
      >
        <LinearGradient
          colors={["#FF8B32", "#FF690F"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.65 }}
          style={styles.face}
        >
          <GlassFace tone="primary" radius={RADIUS.lg} />
          {loading ? (
            <ActivityIndicator color="#191816" />
          ) : (
            <View style={styles.content}>
              {icon}
              <Text style={styles.text}>{label}</Text>
              {!icon ? <ArrowRight size={19} color="#191816" strokeWidth={2.3} /> : null}
            </View>
          )}
        </LinearGradient>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  button: {
    backgroundColor: "#FF690F",
    borderRadius: RADIUS.lg,
    marginTop: SPACING.sm,
    shadowColor: "#FF690F",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 3,
  },
  face: {
    minHeight: 54,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.lg,
  },
  buttonDim: {
    opacity: 0.64,
    shadowOpacity: 0,
    elevation: 0,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
  },
  text: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: FONTS.bold,
    letterSpacing: -0.25,
    textAlign: "center",
    color: "#191816",
  },
});
