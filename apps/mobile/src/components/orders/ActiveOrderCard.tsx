import { GlassPressable } from "@/components/ui/Glass";
import React, { useState } from "react";
import { View, Text, StyleSheet, Pressable, LayoutAnimation, Platform, UIManager } from "react-native";
import { ChevronDown, ChevronRight, Ship, Plane } from "lucide-react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import type { LocalOrder } from "@/db";
import { useI18n } from "@/lib/i18n";
import { OrderInsights } from "./OrderInsights";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface ActiveOrderCardProps {
  order: LocalOrder;
  index: number;
}

export function ActiveOrderCard({ order, index }: ActiveOrderCardProps) {
  const router = useRouter();
  const so = useI18n().locale === "so";
  const [expanded, setExpanded] = useState(index === 0); // first order expanded by default
  const method = order.shipping_method === "sea" ? "sea" : "air";
  const MethodIcon = method === "air" ? Plane : Ship;
  const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
  const date = new Date(order.created_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const toggle = () => {
    Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((e) => !e);
  };

  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={toggle}
        style={({ pressed }) => [styles.header, pressed && styles.cardPressed]}>
        <View style={styles.headerLeft}>
          <View style={[styles.refIcon, { backgroundColor: method === "air" ? COLORS.air + "1A" : COLORS.sea + "1A" }]}>
            <MethodIcon color={method === "air" ? COLORS.air : COLORS.sea} size={20} />
          </View>
          <View style={styles.headerInfo}>
            <Text style={styles.reference}>{order.reference}</Text>
            <Text style={styles.date}>{date} · {method === "air" ? (so ? "Hawada" : "Air") : (so ? "Badda" : "Sea")}</Text>
          </View>
        </View>
        <View style={styles.toggleWrap}>
          {expanded ? (
            <ChevronDown size={20} color={COLORS.primary} />
          ) : (
            <ChevronRight size={20} color={COLORS.primary} />
          )}
        </View>
      </Pressable>

      {/* Collapsible body */}
      {expanded && (
        <View style={styles.body}>
          <OrderInsights order={order} />

          <View style={styles.summaryRow}>
            <View style={styles.summaryBlock}>
              <Text style={styles.summaryLabel}>{so ? "Alaab" : "Items"}</Text>
              <Text style={styles.summaryValue}>{itemCount}</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryBlock}>
              <Text style={styles.summaryLabel}>{so ? "Goobta" : "Destination"}</Text>
              <Text style={styles.summaryValue}>{order.city || "—"}</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryBlock}>
              <Text style={styles.summaryLabel}>{so ? "Wadarta" : "Total"}</Text>
              <Text style={[styles.summaryValue, styles.summaryTotal]}>
                ${order.total_usd.toFixed(2)}
              </Text>
            </View>
          </View>

          {/* Actions */}
          <View style={styles.actions}>
            <GlassPressable accessibilityRole="button"
              style={({ pressed }) => [styles.detailBtn, pressed && { opacity: 0.8 }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push(`/orders/${order.id}`);
              }}
            >
              <Text style={styles.detailBtnText}>{so ? "Faahfaahinta dalabka" : "View order details"}</Text>
            </GlassPressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.black,
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardPressed: { opacity: 0.9 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: { flexDirection: "row", alignItems: "center", flex: 1 },
  refIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  headerInfo: { flex: 1 },
  reference: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
  date: {
    fontSize: 12,
    fontFamily: FONTS.regular,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  toggleWrap: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    marginTop: SPACING.md,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.warmWhite,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.sm,
  },
  summaryBlock: { flex: 1, alignItems: "center" },
  summaryDivider: {
    width: 1,
    height: 24,
    backgroundColor: COLORS.border,
  },
  summaryLabel: {
    textAlign: "center",
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textSecondary,
    marginBottom: 3,
  },
  summaryValue: {
    textAlign: "center",
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.black,
  },
  summaryTotal: {
    color: COLORS.black,
    fontFamily: FONTS.bold,
  },
  actions: {
    flexDirection: "row",
    marginTop: SPACING.md,
  },
  detailBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  detailBtnText: {
    color: COLORS.black,
    fontSize: 14,
    fontFamily: FONTS.bold,
  },
});
