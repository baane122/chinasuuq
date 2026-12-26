import React from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { CircleCheck, PackageOpen, Sparkle } from "lucide-react-native";
import { FadeIn } from "@/components/animations/FadeIn";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";
import { formatUSD } from "@/lib/utils";
import { openOrderValue, paidOrderTotal } from "@/lib/orderProgress";
import type { LocalOrder } from "@/db";

export function OrderOverview({
  orders,
  open,
  delivered,
}: {
  orders: LocalOrder[];
  open: LocalOrder[];
  delivered: number;
}) {
  const so = useI18n().locale === "so";
  const { width, fontScale } = useWindowDimensions();
  const paid = paidOrderTotal(orders);
  const value = openOrderValue(open);
  const isActive = open.length > 0;
  const count = orders.filter((o) => o.synced).length;
  const label = isActive
    ? so
      ? "Qiimaha dalabyada socda"
      : "Active order value"
    : paid
      ? so
        ? "Lacagta la bixiyay"
        : "Total paid"
      : so
        ? "Dalabyada la diray"
        : "Orders submitted";
  const air = isActive && open.every((order) => order.shipping_method === "air");
  const art = air
    ? require("../../../assets/hargeisa/airlift.webp")
    : isActive
      ? require("../../../assets/hargeisa/screens-tracking.webp")
      : require("../../../assets/hargeisa/icons-packaging.webp");
  const narrow = width < 360 || fontScale > 1.2;
  return (
    <LinearGradient
      colors={["#FFF8ED", "#FFE4C8", "#FFB574"]}
      locations={[0, 0.57, 1]}
      start={{ x: 0.07, y: 0 }}
      end={{ x: 1, y: 0.85 }}
      style={s.overview}
    >
      <View pointerEvents="none" style={s.halo} />
      <View pointerEvents="none" style={s.orbit} />
      <View style={s.row}>
        <View style={s.copy}>
          <Text style={s.caption}>{label}</Text>
          <Text
            style={[s.value, narrow && s.small]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
          >
            {isActive ? formatUSD(value) : paid ? formatUSD(paid) : count}
          </Text>
          <View style={s.counts}>
            <View style={s.inline}>
              <PackageOpen size={14} color={COLORS.primaryDark} />
              <Text style={s.tag}>
                {open.length} {so ? "socda" : "active"}
              </Text>
            </View>
            <View style={s.inline}>
              <CircleCheck size={14} color={COLORS.primaryDark} />
              <Text style={s.tag}>
                {delivered} {so ? "la geeyay" : "delivered"}
              </Text>
            </View>
          </View>
          {isActive && paid > 0 && (
            <Text style={s.paid}>
              {so ? "Guud ahaan la bixiyay" : "Total paid"} · {formatUSD(paid)}
            </Text>
          )}
        </View>
        <View accessible={false} pointerEvents="none" style={[s.artBox, narrow && s.artSmall]}>
          <Sparkle style={s.glint} fill="#FFFFFF" color="#FFFFFF" size={14} />
          <FadeIn delay={90} fromY={9} duration={480} style={StyleSheet.absoluteFill}>
            <Image style={StyleSheet.absoluteFill} source={art} contentFit="contain" accessible={false} />
          </FadeIn>
        </View>
      </View>
    </LinearGradient>
  );
}
const s = StyleSheet.create({
  overview: { borderRadius: 25, overflow: "hidden", borderWidth: 1, borderColor: "#FFD7AE", marginTop: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 18,
    paddingRight: 5,
    paddingVertical: 7,
    gap: 2,
  },
  copy: { flex: 1, paddingVertical: 10 },
  caption: { fontFamily: FONTS.semibold, color: "#73300B", fontSize: 13 },
  value: {
    fontFamily: FONTS.bold,
    fontSize: 36,
    letterSpacing: -1.6,
    color: COLORS.black,
    marginTop: 3,
    marginBottom: 11,
    fontVariant: ["tabular-nums"],
  },
  small: { fontSize: 30, letterSpacing: -1 },
  counts: { flexDirection: "row", flexWrap: "wrap", gap: 9, rowGap: 4 },
  inline: { flexDirection: "row", alignItems: "center", gap: 4 },
  tag: { fontFamily: FONTS.semibold, color: "#603019", fontSize: 11.5, flexShrink: 1 },
  paid: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.textSecondary, marginTop: 7 },
  artBox: { width: "38%", maxWidth: 175, height: 126 },
  artSmall: { width: "31%", height: 103 },
  glint: { position: "absolute", top: "12%", left: "10%" },
  halo: {
    position: "absolute",
    width: 251,
    height: 251,
    borderRadius: 130,
    borderWidth: 1,
    borderColor: "#FFFFFF6E",
    backgroundColor: "#FFFFFF26",
    right: -63,
    top: -36,
  },
  orbit: {
    position: "absolute",
    width: 297,
    height: 135,
    borderRadius: 150,
    borderWidth: 1,
    borderColor: "#FFFFFFC2",
    right: -57,
    top: 2,
    transform: [{ rotate: "-27deg" }],
  },
});
