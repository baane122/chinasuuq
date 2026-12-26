import { GlassPressable } from "@/components/ui/Glass";
import { useI18n } from "@/lib/i18n";
import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Minus, Plus } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, FONTS } from "@/lib/theme";

interface QuantitySelectorProps {
  value: number;
  onChange: (qty: number) => void;
  min?: number;
  max?: number;
  /** Step when the supplier sells by the carton (pack size). Defaults to 1. */
  step?: number;
  /** Render an internal "Quantity" heading. Off when the section already titles it. */
  showLabel?: boolean;
  label?: string;
}

export default function QuantitySelector({
  value,
  onChange,
  min = 1,
  max = 999,
  step = 1,
  showLabel = false,
  label = "Quantity",
}: QuantitySelectorProps) {
  const so = useI18n().locale === "so";
  const bump = (delta: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onChange(Math.min(max, Math.max(min, value + delta)));
  };

  return (
    <View style={[styles.section, !showLabel && styles.sectionTight]}>
      {showLabel && <Text style={styles.sectionTitle}>{label}</Text>}
      <View style={styles.row}>
        <GlassPressable
          style={styles.btn}
          onPress={() => bump(-step)}
          disabled={value <= min}
          accessibilityRole="button"
          accessibilityLabel={so ? `Yaree tirada ${step}` : step > 1 ? `Decrease by ${step}` : "Decrease quantity"}
        >
          <Minus size={18} color={value <= min ? COLORS.gray400 : COLORS.black} />
        </GlassPressable>
        <Text accessibilityLiveRegion="polite" style={styles.qty}>{value}</Text>
        <GlassPressable tone="primary"
          style={styles.btn}
          onPress={() => bump(step)}
          disabled={value >= max}
          accessibilityRole="button"
          accessibilityLabel={so ? `Kordhi tirada ${step}` : step > 1 ? `Increase by ${step}` : "Increase quantity"}
        >
          <Plus size={18} color={value >= max ? COLORS.gray400 : COLORS.black} />
        </GlassPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingVertical: SPACING.sm,
  },
  sectionTight: { paddingVertical: 0 },
  sectionTitle: {
    fontSize: 16,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6, backgroundColor: COLORS.gray100, padding: 4, borderRadius: 26,
    borderColor: COLORS.border, borderWidth: StyleSheet.hairlineWidth,
  },
  btn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  qty: {
    fontSize: 18,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    minWidth: 40, fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
});
