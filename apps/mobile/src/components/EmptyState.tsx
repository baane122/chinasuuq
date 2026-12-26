import { GlassPressable } from "@/components/ui/Glass";
import React, { useEffect, useRef } from "react";
import { Animated, View, Text, StyleSheet, useWindowDimensions } from "react-native";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { Image } from "expo-image";
import { Package } from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";

interface EmptyStateProps {
  icon?: React.ReactNode;
  image?: number; // require("...") asset source
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function EmptyState({
  icon,
  image,
  title,
  subtitle,
  actionLabel,
  onAction,
  compact,
}: EmptyStateProps) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = usePrefersReduceMotion();
  const size = compact ? 96 : Math.min(210, width * 0.5, height * 0.25);
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.9);
    const reveal = Animated.spring(scale, {
      toValue: 1,
      friction: 7,
      tension: 100,
      useNativeDriver: true,
    });
    reveal.start();
    return () => reveal.stop();
  }, [scale, reduceMotion]);

  return (
    <View style={[styles.wrap, (compact || height < 600) && styles.wrapCompact]}>
      <Animated.View style={[styles.art, { transform: [{ scale }] }]}>
        {image ? (
          <Image
            source={image}
            style={{ width: size, height: size }}
            contentFit="contain"
            transition={reduceMotion ? 0 : 150}
          />
        ) : (
          <View style={[styles.iconContainer, compact && styles.iconContainerCompact]}>
            {icon ?? <Package size={compact ? 32 : 48} color={COLORS.primary} strokeWidth={1.7} />}
          </View>
        )}
      </Animated.View>
      <Text accessibilityRole="header" style={[styles.title, compact && styles.titleCompact]}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {actionLabel && onAction ? (
        <GlassPressable tone="primary"
          accessibilityRole="button"
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.85 }]}
          onPress={onAction}
        >
          <Text style={styles.actionText}>{actionLabel}</Text>
        </GlassPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    paddingTop: SPACING.xxxl + SPACING.lg,
    paddingBottom: SPACING.xl,
    paddingHorizontal: SPACING.xl,
  },
  wrapCompact: {
    paddingTop: SPACING.xl,
  },
  art: {
    marginBottom: SPACING.lg,
  },
  iconContainer: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.softOrange,
    alignItems: "center",
    justifyContent: "center",
  },
  iconContainerCompact: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  title: {
    maxWidth: 380,
    fontSize: 24,
    letterSpacing: -0.9,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.sm,
    textAlign: "center",
  },
  titleCompact: { fontSize: 18, letterSpacing: -0.5 },
  subtitle: {
    maxWidth: 315,
    fontSize: 15,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xl,
    fontFamily: FONTS.regular,
    textAlign: "center",
    lineHeight: 22,
  },
  action: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.pill,
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  actionText: {
    color: COLORS.black,
    fontSize: 15,
    textAlign: "center",
    fontFamily: FONTS.bold,
  },
});