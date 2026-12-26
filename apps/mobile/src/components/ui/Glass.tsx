import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated, Easing, Platform, Pressable, StyleSheet, View,
  type PressableProps, type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { COLORS, RADIUS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";

export type GlassTone = "primary" | "clear" | "peach" | "dark" | "whatsapp";

const fills: Record<GlassTone, string> = {
  primary: COLORS.primary,
  clear: "rgba(255,255,255,0.88)",
  peach: COLORS.softOrange,
  dark: COLORS.darkSurface,
  whatsapp: COLORS.whatsapp,
};

// Shared optical layers, kept independent of the actual hit area. Only the
// dock blurs its backdrop. List cells never sample a scrolling surface.
const reflections = {
  clear: ["#FFFFFFFF", "#FFFFFFBA", "#FFFFFF45", "#FFEAD810", "#E1A9791A", "#FFFFFF30"],
  peach: ["#FFFFFFFF", "#FFFFFF96", "#FFF9EC42", "#FFDEB72B", "#FF913523", "#FFFFFF27"],
  dark: ["#FFFFFF60", "#FFFFFF24", "#FFFFFF08", "#FFFFFF00", "#150B022C", "#FFFFFF0A"],
  primary: ["#FFFFFFBD", "#FFFFFF55", "#FFFFFF25", "#FFFFFF00", "#BB3C0014", "#FFB45970"],
  whatsapp: ["#FFFFFFAD", "#FFFFFF52", "#FFFFFF19", "#FFFFFF00", "#05502C20", "#C8FFDE44"],
} as const;
const stops = [0, 0.09, 0.39, 0.59, 0.9, 1] as const;
export const GlassFace = memo(function GlassFace({
  radius = RADIUS.lg, tone = "clear",
}: {
  radius?: ViewStyle["borderRadius"];
  tone?: GlassTone;
}) {
  const light = tone === "clear" || tone === "peach";
  const dark = tone === "dark";
  return (
    <View accessible={false} pointerEvents="none" style={[
      StyleSheet.absoluteFill, styles.clip, { borderRadius: radius },
    ]}>
      <LinearGradient
        colors={reflections[tone]}
        locations={stops}
        start={{ x: 0.49, y: 0 }} end={{ x: 0.51, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={[
        StyleSheet.absoluteFill, styles.edge, light && styles.lightEdge,
        dark && styles.darkEdge, { borderRadius: radius },
      ]} />
      {!dark && <View style={[StyleSheet.absoluteFill, styles.inner,
        light && styles.lightInner, { borderRadius: typeof radius === "number" ? Math.max(radius - 1, 0) : radius },
      ]} />}
    </View>
  );
});

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type GlassProps = Omit<PressableProps, "children"> & {
  children: ReactNode;
  tone?: GlassTone;
};

/** A regular Pressable with an inset glass face. Layout and hit slop stay on
 * the actual target, so it works as a flex child, a floating button or a tab. */
export function GlassPressable({
  children, style, tone = "clear", onPressIn, onPressOut, disabled, ...props
}: GlassProps) {
  const reduced = usePrefersReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const wasPressed = useRef(false);
  const [pressed, setPressed] = useState(false);
  const customStyle = typeof style === "function" ? style({ pressed }) : style;
  const flattened = StyleSheet.flatten(customStyle);
  const radius = flattened?.borderRadius ?? RADIUS.lg;
  const transform = Array.isArray(flattened?.transform) ? flattened.transform : [];
  useEffect(() => {
    if (reduced || disabled) {
      wasPressed.current = false;
      if (disabled && pressed) setPressed(false);
      scale.setValue(1);
      return;
    }
    if (!pressed && !wasPressed.current) return;
    wasPressed.current = pressed;
    const feedback = pressed
      ? Animated.timing(scale, {
          toValue: 0.965, duration: 95, easing: Easing.out(Easing.quad),
          isInteraction: false, useNativeDriver: Platform.OS !== "web",
        })
      : Animated.spring(scale, {
          toValue: 1, stiffness: 380, damping: 19, mass: 0.7,
          isInteraction: false, useNativeDriver: Platform.OS !== "web",
        });
    feedback.start();
    return () => feedback.stop();
  }, [pressed, disabled, reduced, scale]);

  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      onPressIn={(event) => { setPressed(true); onPressIn?.(event); }}
      onPressOut={(event) => { setPressed(false); onPressOut?.(event); }}
      style={[
        styles.base, { backgroundColor: fills[tone], borderRadius: radius },
        tone === "primary" && styles.orange, customStyle,
        disabled ? styles.disabled : pressed && styles.pressed,
        !reduced && { transform: [...transform, { scale }] },
      ]}
    >
      <GlassFace tone={tone} radius={radius} />
      {children}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  edge: {
    borderWidth: 1, borderColor: "#8D36081C", borderTopColor: "#FFFFFF6B",
    borderBottomColor: "#8F380538",
  },
  inner: { margin: 1, borderWidth: 1, borderColor: "#FFFFFF44", borderTopColor: "#FFFFFF99", borderBottomColor: "#FFFFFF27" },
  lightInner: { borderColor: "#FFFFFFA3", borderTopColor: "#FFFFFFED", borderBottomColor: "#FFFFFF9C" },
  lightEdge: { borderColor: "#96541B23", borderTopColor: "#A36F4322", borderBottomColor: "#8A501E38" },
  darkEdge: { borderColor: "#FFFFFF1A", borderTopColor: "#FFFFFF44", borderBottomColor: "#00000024" },
  base: {
    minHeight: 44, shadowColor: "#5B3218", shadowOpacity: 0.10,
    shadowOffset: { width: 0, height: 3 }, shadowRadius: 6, elevation: 2,
  },
  orange: { shadowColor: "#E85300", shadowOpacity: 0.21, shadowRadius: 8 },
  pressed: { opacity: 0.91, shadowOpacity: 0.02, elevation: 1 },
  disabled: { opacity: 0.56, shadowOpacity: 0, elevation: 0 },
});
