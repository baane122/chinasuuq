import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AccessibilityInfo, Animated, Platform, StyleSheet, Text, View,
} from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { PlatformPressable } from "expo-router/react-navigation";
import type { BottomTabBarButtonProps } from "expo-router/js-tabs";
import { Home, LayoutGrid, Package, ShoppingBag, User } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { GlassFace } from "./Glass";
import { useDockMetrics } from "./dockMetrics";

const icons = { home: Home, categories: LayoutGrid, basket: ShoppingBag, orders: Package, account: User };
export type DockTab = keyof typeof icons;
const order = Object.keys(icons);
export const dockNeedsTarget = Platform.OS === "android" && Number(Platform.Version) >= 31;

function useOpaqueDock() {
  const [opaque, setOpaque] = useState(Platform.OS === "android" && !dockNeedsTarget);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let live = true;
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setOpaque);
    AccessibilityInfo.isReduceTransparencyEnabled().then(v => { if (live) setOpaque(v); }).catch(() => {});
    return () => { live = false; sub.remove(); };
  }, []);
  return opaque;
}

// Only the single floating bar samples what scrolls underneath it. The lens,
// front rim and individual buttons are lightweight composited layers.
export function DockBackdrop({ active, target }: {
  active: string;
  target: RefObject<React.ComponentRef<typeof View> | null>;
}) {
  const { radius, rim, slot, bottom, inset } = useDockMetrics();
  const opaque = useOpaqueDock();
  const reduced = usePrefersReduceMotion();
  const index = order.indexOf(active);
  const x = Math.max(index, 0) * slot;
  const position = useRef(new Animated.Value(x)).current;
  const lastSlot = useRef(slot);
  useEffect(() => {
    if (reduced || lastSlot.current !== slot || index < 0) {
      lastSlot.current = slot;
      position.setValue(x);
      return;
    }
    const animation = Animated.spring(position, {
      toValue: x, mass: 0.85, stiffness: 340, damping: 31,
      useNativeDriver: Platform.OS !== "web", isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [position, x, index, slot, reduced]);

  const curve = { borderRadius: radius };
  const lensRadius = radius - rim;
  return (
    <>
    <LinearGradient pointerEvents="none" colors={["#FFFCF800", "#FFFCF83D", "#FFFCF8F5"]}
      locations={[0, 0.54, 1]}
      style={{ position: "absolute", top: -12, bottom: -bottom, left: -inset, right: -inset }} />
    <View accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shell, curve]}>
      <View style={[StyleSheet.absoluteFill, styles.clip, curve, opaque && styles.opaque]}>
        {!opaque && <BlurView
          key={dockNeedsTarget ? active : "material"}
          {...(dockNeedsTarget ? { blurTarget: target, blurMethod: "dimezisBlurViewSdk31Plus" as const } : {})}
          tint="light" intensity={68} style={[StyleSheet.absoluteFill, curve]}
        />}
        <LinearGradient colors={["#FFFFFFEC", "#FFFFFF92", "#FFF9F196", "#FFF6E8D4"]}
          locations={[0, 0.24, 0.76, 1]} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={["#FFFFFFA6", "#FFFFFF00", "#FFFFFF4F"]}
          start={{ x: 0, y: 0 }} end={{ x: 0.92, y: 0.75 }} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.edge, curve]} />
        <View style={[StyleSheet.absoluteFill, styles.inner, { borderRadius: radius - 1 }]} />
      </View>
      {index >= 0 && (
        <Animated.View testID="dock-selection" style={[styles.lens, {
          width: slot, left: rim, top: rim, bottom: rim, borderRadius: lensRadius,
          transform: [{ translateX: position }],
        }]}>
          <LinearGradient colors={["#FFFAF3", "#FFEBD5", "#FFD1A4"]}
            start={{ x: 0.28, y: 0 }} end={{ x: 0.66, y: 1 }}
            style={[StyleSheet.absoluteFill, { borderRadius: lensRadius }]} />
          <View style={[StyleSheet.absoluteFill, styles.lensEdge, { borderRadius: lensRadius }]} />
          <View style={[StyleSheet.absoluteFill, styles.inner, { borderRadius: lensRadius - 1 }]} />
        </Animated.View>
      )}
    </View>
    </>
  );
}

export function DockButton({ tab, label, count = 0, button }: {
  tab: DockTab; label: string; count?: number; button: BottomTabBarButtonProps;
}) {
  const { short, compact, slot } = useDockMetrics();
  const selected = !!button["aria-selected"];
  const reduced = usePrefersReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const Icon = icons[tab];
  const bag = tab === "basket";
  const large = slot > 88;
  const iconSize = short ? 19 : compact ? 21 : large ? 26 : 23;
  const size = short ? 10 : compact ? 10.6 : large ? 13 : 11.6;
  const resize = (down: boolean) => {
    if (reduced) { scale.setValue(1); return; }
    Animated.spring(scale, { toValue: down ? 0.9 : 1, stiffness: 460, mass: 0.65,
      damping: down ? 28 : 16, useNativeDriver: Platform.OS !== "web", isInteraction: false }).start();
  };
  return (
    <PlatformPressable
      {...button}
      testID={'dock-' + tab}
      aria-label={count > 0 ? label + ", " + count : label}
      pressOpacity={0.8}
      pressColor="transparent"
      onPressIn={(e) => { resize(true); button.onPressIn?.(e); }}
      onPressOut={(e) => { resize(false); button.onPressOut?.(e); }}
      style={styles.button}
    >
      <Animated.View style={[styles.face, { gap: short ? 1 : 3, transform: [{ scale }] }]}>
        <View style={[styles.icon, { height: iconSize + 8, width: iconSize + 21 }, bag && styles.bag]}>
          {bag && <GlassFace tone="primary" radius={13} />}
          <Icon size={iconSize} color={selected && !bag ? "#983500" : COLORS.darkSurface}
            strokeWidth={selected ? 2.4 : 2.05} />
          {count > 0 && <View style={styles.badge}>
            <Text maxFontSizeMultiplier={1.15} style={styles.badgeText}>{count > 99 ? "99+" : count}</Text>
          </View>}
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.83}
          maxFontSizeMultiplier={large ? 1.25 : 1.1}
          style={[styles.label, selected && styles.selected, { fontSize: size, lineHeight: Math.ceil(size * 1.24) }]}>
          {label}
        </Text>
      </Animated.View>
    </PlatformPressable>
  );
}

const styles = StyleSheet.create({
  shell: {
    shadowColor: "#643513", shadowRadius: 15, shadowOpacity: 0.19,
    shadowOffset: { width: 0, height: 5 }, backgroundColor: "#FFFDF924", elevation: 8,
  },
  clip: { overflow: "hidden" },
  opaque: { backgroundColor: COLORS.warmWhite },
  edge: { borderWidth: 1, borderColor: "#96592B35", borderTopColor: "#A97F5727", borderBottomColor: "#8E552B4B" },
  inner: { margin: 1, borderWidth: 1.25, borderColor: "#FFFFFFD9", borderBottomColor: "#FFFFFF88" },
  lens: {
    position: "absolute", backgroundColor: COLORS.softOrange, shadowColor: "#DF6608",
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 5, shadowOpacity: 0.19,
  },
  lensEdge: { borderWidth: 1, borderColor: "#ED8F405E", borderBottomColor: "#DD750B66" },
  button: { flex: 1, justifyContent: "center", alignItems: "center", borderRadius: 19 },
  face: { width: "100%", alignItems: "center", justifyContent: "center" },
  icon: { alignItems: "center", justifyContent: "center" },
  bag: {
    borderRadius: 13, backgroundColor: COLORS.primary, shadowColor: COLORS.primaryDark,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 4, elevation: 2,
  },
  label: { fontFamily: FONTS.bold, letterSpacing: -0.32, color: COLORS.darkSurface, textAlign: "center" },
  selected: { color: "#8B3100" },
  badge: {
    minWidth: 17, height: 17, paddingHorizontal: 3, position: "absolute", top: -4, right: -5,
    backgroundColor: COLORS.darkSurface, borderRadius: 11, borderColor: COLORS.white,
    borderWidth: 1, justifyContent: "center", alignItems: "center",
  },
  badgeText: { color: COLORS.white, fontSize: 9, fontFamily: FONTS.bold, lineHeight: 12 },
});
