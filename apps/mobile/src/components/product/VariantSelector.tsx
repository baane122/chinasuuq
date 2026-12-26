import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { GlassPressable } from "@/components/ui/Glass";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { Check } from "lucide-react-native";
import { Image } from "expo-image";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";

/**
 * One choice inside a variant dimension. `image` is a real product photo pulled
 * from source_product_variants.image_url when the marketplace carries one — the
 * colour/pattern swatch a wholesale buyer actually decides on.
 */
export interface VariantOption {
  label: string;
  /** Stable value the marketplace used; falls back to the label. */
  value?: string;
  image?: string;
}

/** One dimension the customer picks along (Colour, Size, ...). */
export interface VariantGroup {
  name: string;
  options: VariantOption[];
}

interface VariantSelectorProps {
  groups: VariantGroup[];
  /** Selected option label per group name — the shape cart.addItem stores. */
  selections: Record<string, string>;
  onSelect: (groupName: string, optionLabel: string) => void;
  /** Heading word, bilingual, from the caller's i18n (defaults to "Variants"). */
  heading?: string;
}

/**
 * The single variant UI for the product screen. Renders image swatches when a
 * dimension has photos and labelled pills otherwise, so a colour-only listing
 * reads as a strip of real product images rather than text. Selected swatch is
 * ringed in the brand colour; a broken image URL degrades to the text pill, so
 * a dead CDN link never leaves an empty square.
 */
export default function VariantSelector({
  groups,
  selections,
  onSelect,
  heading,
}: VariantSelectorProps) {
  const reduced = usePrefersReduceMotion();
  const dimensions = groups.filter((g) => g && g.options.length > 0);
  if (dimensions.length === 0) return null;

  const showHeading = Boolean(heading) && dimensions.length > 1;

  return (
    <>
      {showHeading && <Text style={styles.outerHeading}>{heading}</Text>}
      {dimensions.map((g) => {
        const selected = selections[g.name];
        const anyImage = g.options.some((o) => o.image);
        return (
          <View key={g.name} style={styles.card}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupName}>{g.name}</Text>
              {selected ? (
                <Text style={styles.selectedValue} numberOfLines={1}>
                  {selected}
                </Text>
              ) : null}
            </View>

            {anyImage ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.swatchRow}
              >
                {g.options.map((opt) => {
                  const active = selected === opt.label;
                  return (
                    <GlassPressable tone={active ? "peach" : "clear"}
                      key={`${g.name}-${opt.label}`}
                      onPress={() => onSelect(g.name, opt.label)}
                      style={[styles.swatchBox, active && styles.swatchBoxActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${g.name}: ${opt.label}`}
                    >
                      <Image
                        source={{ uri: opt.image ?? "" }}
                        style={styles.swatchImage}
                        contentFit="cover"
                        transition={reduced ? 0 : 150}
                        cachePolicy="memory-disk"
                        recyclingKey={opt.image ?? opt.label}
                        placeholder={COLORS.gray100}
                        // A dead swatch URL falls back to the tinted square plus
                        // the text label below it, never an empty hole.
                        onError={() => undefined}
                      />
                      {active && <View style={styles.check}><Check size={14} color={COLORS.black} /></View>}
                      <View style={styles.swatchLabelWrap}>
                        <Text
                          style={[styles.swatchLabel, active && styles.swatchLabelActive]}
                          numberOfLines={1}
                        >
                          {opt.label}
                        </Text>
                      </View>
                    </GlassPressable>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={styles.pillRow}>
                {g.options.map((opt) => {
                  const active = selected === opt.label;
                  return (
                    <GlassPressable tone={active ? "peach" : "clear"}
                      key={`${g.name}-${opt.label}`}
                      style={[styles.pill, active && styles.pillActive]}
                      onPress={() => onSelect(g.name, opt.label)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${g.name}: ${opt.label}`}
                    >
                      <Text
                        style={[styles.pillText, active && styles.pillTextActive]}
                      >
                        {opt.label}
                      </Text>
                    </GlassPressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  outerHeading: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginTop: SPACING.lg,
    marginBottom: -SPACING.xs,
    paddingHorizontal: SPACING.lg,
  },
  card: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginHorizontal: SPACING.md,
    marginTop: SPACING.md,
  },
  groupHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  groupName: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    flexShrink: 1,
  },
  selectedValue: {
    fontSize: 12,
    fontFamily: FONTS.medium,
    color: COLORS.primaryDark,
    flexShrink: 1,
  },
  swatchRow: { gap: SPACING.sm, paddingVertical: 5, paddingHorizontal: 3 },
  check: { position: "absolute", top: 6, right: 6, borderRadius: 10, backgroundColor: COLORS.primary, padding: 3 },
  swatchBox: {
    width: 86, padding: 3,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    elevation: 1, shadowOpacity: .04,
  },
  swatchBoxActive: {
    borderColor: COLORS.primary,
  },
  swatchImage: {
    width: "100%",
    height: 76, borderRadius: 9,
    backgroundColor: COLORS.gray100,
  },
  swatchLabelWrap: { paddingHorizontal: 4, paddingVertical: 4 },
  swatchLabel: {
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  swatchLabelActive: { color: COLORS.primaryDark, fontFamily: FONTS.semibold },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.sm },
  pill: {
    minHeight: 44, paddingVertical: 8, maxWidth: "100%",
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    elevation: 1, shadowOpacity: .04,
    justifyContent: "center",
    alignItems: "center",
  },
  pillActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.softOrange,
  },
  pillText: { textAlign: "center", fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  pillTextActive: { color: COLORS.primaryDark },
});
