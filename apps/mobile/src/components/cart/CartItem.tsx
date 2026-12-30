import { GlassPressable } from "@/components/ui/Glass";
import { useI18n } from "@/lib/i18n";
import React from "react";
import { ListingImage } from "@/components/product/ListingImage";
import type { ListingMedia } from "@/lib/somaliaPicks";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { Minus, Plus, Trash2, AlertTriangle } from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";

interface CartItemProps {
  product: ListingMedia;
  title: string;
  variant: string;
  quantity: number;
  price: string;
  /** Omit a direction at a supplier or basket quantity limit. */
  onIncrease?: () => void;
  onDecrease?: () => void;
  onRemove: () => void;
  /**
   * Inline MOQ warning — never a modal: a customer mid-edit must see the rule
   * attached to the line it applies to. From validateCartItem(), whose rules come
   * from the product's resolved MOQ (moqOrderRules), not from `product.moq`.
   */
  warning?: string | null;
  /** Label for the one-tap fix, e.g. "Set 20". */
  fixLabel?: string | null;
  /** Jump the quantity to the smallest that satisfies the supplier's rules. */
  onFix?: () => void;
  /** Structural facts read off the listing: "Sold in cartons of 48 pieces". */
  notes?: string[];
}

export default function CartItem({
  product,
  title,
  variant,
  quantity,
  price,
  onIncrease,
  onDecrease,
  onRemove,
  warning,
  fixLabel,
  onFix,
  notes,
}: CartItemProps) {
  const so = useI18n().locale === "so";
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <ListingImage product={product} style={styles.image}>
          <View style={[styles.image, styles.imageFallback]}>
            <Image source={require("../../../assets/icons/packaging.webp")} style={{width: 48, height: 48}} contentFit="contain" />
          </View>
        </ListingImage>
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={2}>
            {title}
          </Text>
          {!!variant && <Text style={styles.variant}>{variant}</Text>}
          <Text style={styles.price}>{price}</Text>
          <View style={styles.qtyRow}>
            <TouchableOpacity style={[styles.qtyBtn, !onDecrease && styles.disabled]} accessibilityRole="button"
              disabled={!onDecrease} accessibilityState={{ disabled: !onDecrease }}
              accessibilityLabel={so ? "Yaree tirada" : "Decrease quantity"} hitSlop={5} onPress={onDecrease} activeOpacity={0.7}>
              <Minus size={16} color={COLORS.black} />
            </TouchableOpacity>
            <Text style={styles.qtyNum}>{quantity}</Text>
            <TouchableOpacity style={[styles.qtyBtn, !onIncrease && styles.disabled]} accessibilityRole="button"
              disabled={!onIncrease} accessibilityState={{ disabled: !onIncrease }}
              accessibilityLabel={so ? "Kordhi tirada" : "Increase quantity"} hitSlop={5} onPress={onIncrease} activeOpacity={0.7}>
              <Plus size={16} color={COLORS.black} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.removeBtn} accessibilityRole="button" accessibilityLabel={so ? "Ka saar" : "Remove item"} hitSlop={5} onPress={onRemove} activeOpacity={0.7}>
              <Trash2 size={16} color={COLORS.error} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
      {!!notes?.length && (
        <View style={styles.notesRow}>
          {notes.map((n) => (
            <Text key={n} style={styles.noteText}>
              {n}
            </Text>
          ))}
        </View>
      )}

      {warning ? (
        <View style={styles.warningRow}>
          <AlertTriangle size={14} color={COLORS.warning} />
          <Text style={styles.warningText}>
            {warning}
          </Text>
          {fixLabel && onFix ? (
            <GlassPressable accessibilityRole="button" style={styles.fixBtn} onPress={onFix}>
              <Text style={styles.fixText}>{fixLabel}</Text>
            </GlassPressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  card: {
    borderWidth: 1, borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  image: {
    width: 80,
    height: 80,
    borderRadius: RADIUS.md,
  },
  info: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  name: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  variant: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  price: {
    fontSize: 16,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginTop: 4,
  },
  qtyRow: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
  qtyBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.warmWhite,
  },
  disabled: { opacity: 0.34 },
  qtyNum: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
    minWidth: 24,
    textAlign: "center",
  },
  removeBtn: {
    marginLeft: "auto",
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  notesRow: { marginTop: SPACING.xs, gap: 1 },
  noteText: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  warningRow: {
    marginTop: SPACING.sm,
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  warningText: { fontSize: 12, fontFamily: FONTS.medium, color: "#774009", flex: 1 },
  fixBtn: {
    backgroundColor: COLORS.white,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 9,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.warning,
  },
  fixText: { fontSize: 12, fontFamily: FONTS.semibold, color: "#774009" },
  imageFallback: {
    backgroundColor: COLORS.gray100,
    alignItems: "center",
    justifyContent: "center",
  },
});
