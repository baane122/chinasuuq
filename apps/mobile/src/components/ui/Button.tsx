import { GlassPressable, type GlassTone } from "./Glass";
import React from "react";
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  GestureResponderEvent,
} from "react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "whatsapp";

interface ButtonProps {
  title: string;
  onPress: (event: GestureResponderEvent) => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
  fullWidth?: boolean;
  size?: "sm" | "md" | "lg";
}

const tones: Partial<Record<ButtonVariant, GlassTone>> = {
  primary: "primary",
  secondary: "peach",
  outline: "clear",
  whatsapp: "whatsapp",
};

const VARIANT_STYLES: Record<ButtonVariant, { container: ViewStyle; text: TextStyle }> = {
  primary: {
    container: { backgroundColor: COLORS.primary },
    text: { color: COLORS.black },
  },
  secondary: {
    container: { backgroundColor: COLORS.softOrange },
    text: { color: "#A03604" },
  },
  outline: {
    container: { backgroundColor: "transparent", borderWidth: 1.5, borderColor: COLORS.border },
    text: { color: COLORS.black },
  },
  ghost: {
    container: { backgroundColor: "transparent" },
    text: { color: "#A03604" },
  },
  whatsapp: {
    container: { backgroundColor: COLORS.whatsapp },
    text: { color: COLORS.black },
  },
};

const SIZE_STYLES: Record<string, { container: ViewStyle; text: TextStyle }> = {
  sm: {
    container: { minHeight: 44, paddingVertical: 8, paddingHorizontal: SPACING.lg },
    text: { fontSize: 13 },
  },
  md: {
    container: { minHeight: 48, paddingVertical: 10, paddingHorizontal: SPACING.xl },
    text: { fontSize: 15 },
  },
  lg: {
    container: { minHeight: 56, paddingVertical: 12, paddingHorizontal: SPACING.xxl },
    text: { fontSize: 16 },
  },
};

export function Button({
  title,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  icon,
  style,
  textStyle,
  fullWidth = true,
  size = "md",
}: ButtonProps) {
  const variantStyle = VARIANT_STYLES[variant];
  const sizeStyle = SIZE_STYLES[size];

  const Target = variant === "ghost" ? Pressable : GlassPressable;
  return (
    <Target
      {...(variant === "ghost" ? {} : { tone: tones[variant] })}
      style={[
        styles.container,
        variantStyle.container,
        sizeStyle.container,
        fullWidth && styles.fullWidth,
        (disabled || loading) && styles.disabled,
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy: loading, disabled: disabled || loading }}
      onPress={onPress}
      disabled={disabled || loading}
    >
      {loading ? (
        <ActivityIndicator
          color={variantStyle.text.color}
          size="small"
        />
      ) : (
        <>
          {icon}
          <Text
            style={[
              styles.text,
              variantStyle.text,
              sizeStyle.text,
              icon ? { marginLeft: 8 } : undefined,
              textStyle,
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </Target>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.lg,
    minHeight: 44,
  },
  fullWidth: {
    width: "100%",
  },
  text: {
    flexShrink: 1,
    textAlign: "center",
    fontFamily: FONTS.semibold,
  },
  disabled: {
    opacity: 0.5,
  },
});
