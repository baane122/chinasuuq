import React, { useState } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { ChevronDown, ArrowRight, ChevronUp, Ship, Plane, Wallet } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { GlassPressable } from "@/components/ui/Glass";
import { FadeIn } from "@/components/animations/FadeIn";
import { COLORS, FONTS } from "@/lib/theme";
import type { LocalOrder } from "@/db";
import { useI18n } from "@/lib/i18n";
import { orderLabel, paymentLabel } from "@/lib/orderProgress";
import { formatUSD } from "@/lib/utils";
import { OrderInsights } from "./OrderInsights";
import { OrderLine } from "./OrderTicket";

export function ActiveOrderCard({ order, index }: { order: LocalOrder; index: number }) {
  const router = useRouter();
  const so = useI18n().locale === "so";
  const [expanded, setExpanded] = useState(index === 0);
  const air = order.shipping_method === "air";
  const Mode = air ? Plane : Ship;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const date = new Date(order.created_at);
  const day = Number.isFinite(date.valueOf())
    ? date.toLocaleDateString(so ? "so-SO" : "en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";
  return (
    <View style={s.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          Haptics.selectionAsync();
          setExpanded(!expanded);
        }}
        style={({ pressed }) => pressed && s.pressed}
      >
        <LinearGradient
          colors={["#FFFAF3", "#FFE2C4", "#FFCB96"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={s.head}
        >
          <View style={s.row}>
            <View style={s.grow}>
              <Text style={s.ref}>{order.reference}</Text>
              <Text style={s.date}>{expanded ? day : orderLabel(order, so)}</Text>
            </View>
            <View style={s.toggle}>
              <Chevron size={19} color={COLORS.black} />
            </View>
          </View>
          {expanded && !!order.city && (
            <View style={s.lane}>
              <Text style={s.port}>{so ? "Shiinaha" : "China"}</Text>
              <View style={s.path} />
              <Mode color={COLORS.primaryDark} size={21} strokeWidth={2.2} />
              <View style={s.path} />
              <Text style={s.port}>{order.city}</Text>
            </View>
          )}
        </LinearGradient>
      </Pressable>
      {expanded && (
        <FadeIn duration={240} fromY={5} style={s.body}>
          <OrderLine order={order} simple />
          <OrderInsights order={order} />
          <View style={s.summary}>
            <View style={s.money}>
              <Wallet size={16} color={COLORS.textSecondary} />
              <Text style={s.pay}>
                {so ? "Lacag bixinta" : "Payment"} · {paymentLabel(order.payment_status, so)}
              </Text>
            </View>
            <Text style={s.total}>{formatUSD(order.total_usd)}</Text>
          </View>
          <GlassPressable
            tone="primary"
            style={s.action}
            onPress={() => router.push(`/orders/${order.id}`)}
          >
            <Text style={s.actionText}>{so ? "Faahfaahinta dalabka" : "View order details"}</Text>
            <ArrowRight size={18} color={COLORS.black} />
          </GlassPressable>
        </FadeIn>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 24,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: "#713100",
    shadowOffset: { width: 0, height: 5 },
    shadowRadius: 14,
    shadowOpacity: 0.065,
    elevation: 2,
  },
  head: { padding: 16, borderRadius: 23, gap: 16 },
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  grow: { flex: 1, gap: 3 },
  ref: { fontSize: 16, fontFamily: FONTS.bold, letterSpacing: -0.3, color: COLORS.black },
  date: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  toggle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FFFFFFBA",
    justifyContent: "center",
    alignItems: "center",
  },
  lane: { flexDirection: "row", alignItems: "center", gap: 7 },
  path: { height: 1, flex: 1, minWidth: 10, backgroundColor: "#DD873D" },
  port: { fontFamily: FONTS.bold, color: "#673012", fontSize: 15, flexShrink: 1, maxWidth: "49%" },
  body: { paddingHorizontal: 16, paddingBottom: 16 },
  summary: {
    marginVertical: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  money: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  pay: { fontFamily: FONTS.medium, color: COLORS.textSecondary, fontSize: 13, flexShrink: 1 },
  total: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 19, letterSpacing: -0.5 },
  action: {
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  actionText: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 14, flexShrink: 1 },
  pressed: { opacity: 0.83 },
});
