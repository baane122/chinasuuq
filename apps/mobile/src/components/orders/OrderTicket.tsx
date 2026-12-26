import { useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Plane,
  Ship,
  Truck,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";
import { formatUSD } from "@/lib/utils";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { buildOrderProgress } from "@/lib/orderProgress";
import { listingMedia } from "@/lib/somaliaPicks";
import type { LocalOrder, LocalOrderItem } from "@/db";

export function OrderPhoto({ item, size = 70 }: { item?: LocalOrderItem; size?: number }) {
  const { pick, photos } = listingMedia({ title_english: item?.product_name }, item?.image_url);
  const [failed, setFailed] = useState("");
  const uri = photos.find((url) => /^https:\/\/[^/@\s]+\//i.test(url) && url !== failed);
  const fallback = pick?.image ?? require("../../../assets/hargeisa/icons-packaging.webp");
  return (
    <View style={[s.cover, { width: size, height: size }]}>
      <Image
        source={uri ? { uri } : fallback}
        contentFit={uri ? "contain" : "cover"}
        style={StyleSheet.absoluteFill}
        accessible={false}
        cachePolicy="memory-disk"
        onError={uri ? () => setFailed(uri) : undefined}
      />
    </View>
  );
}

export function OrderLine({ order, simple }: { order: LocalOrder; simple?: boolean }) {
  const so = useI18n().locale === "so";
  const first = order.items[0];
  const count = order.items.reduce((sum, row) => sum + row.quantity, 0);
  const total = count + (so ? " xabbo" : count === 1 ? " piece" : " pieces");
  const viaAir = order.shipping_method === "air";
  const Method = viaAir ? Plane : Ship;
  const label = viaAir ? (so ? "Hawada" : "Air") : so ? "Badda" : "Sea";
  return (
    <View style={s.product}>
      <OrderPhoto item={first} />
      <View style={s.grow}>
        <Text style={s.name} numberOfLines={2}>
          {first?.product_name || (so ? "Dalab" : "Order")}
        </Text>
        <Text style={s.meta} numberOfLines={2}>
          {[
            count > 0 && total,
            order.items.length > 1 ? order.items.length + (so ? " nooc" : " products") : first?.variant,
          ]
            .filter(Boolean)
            .join("  ·  ")}
        </Text>
        <View style={s.route}>
          <Method size={14} color={COLORS.primaryDark} />
          <Text style={s.routeText} numberOfLines={2}>
            {[label, !simple && order.city].filter(Boolean).join("  ·  ")}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function OrderTicket({ order, onTrack }: { order: LocalOrder; onTrack: () => void }) {
  const router = useRouter();
  const so = useI18n().locale === "so";
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width < 386 || fontScale > 1.05 || order.total_usd >= 1000;
  const { events, current } = buildOrderProgress(order, so);
  const delivered = order.status === "delivered";
  const problem = order.status === "cancelled" || (!order.synced && !!order.sync_issue);
  const trackable = !delivered && !problem && order.synced && events.length > 1;
  const tint = delivered ? "#08734B" : problem ? "#AF2B1E" : COLORS.primaryDark;
  const Status = delivered
    ? CheckCircle2
    : problem
      ? CircleAlert
      : trackable && order.status !== "pending"
        ? Truck
        : Clock3;
  const date = new Date(order.created_at);
  const shortDate = Number.isFinite(date.valueOf())
    ? date.toLocaleDateString(so ? "so-SO" : "en-US", {
        month: "short",
        day: "numeric",
        ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
      })
    : "";
  const open = () => router.push(`/orders/${order.id}`);
  return (
    <View style={[s.ticket, height < 690 && { paddingVertical: 11 }]}>
      <Pressable accessibilityRole="button" onPress={open} style={({ pressed }) => pressed && s.pressed}>
        <View style={s.header}>
          <Text selectable={false} style={s.ref}>
            {order.reference}
          </Text>
          <Text style={s.date}>{shortDate}</Text>
        </View>
        <OrderLine order={order} />
        <View style={s.status}>
          <Status size={16} color={tint} strokeWidth={2.2} />
          <Text style={[s.statusLabel, { color: tint }]}>{current}</Text>
        </View>
        {events.length > 1 && (
          <View style={s.progress} accessible={false}>
            {events.map((event) => (
              <View
                key={event.status}
                style={[
                  s.segment,
                  event.done && { backgroundColor: delivered ? "#159D70" : COLORS.primary },
                ]}
              />
            ))}
          </View>
        )}
      </Pressable>
      <View
        style={[
          s.bottom,
          (fontScale > 1.25 || order.total_usd >= 100000 || (width < 380 && order.total_usd >= 1000)) &&
            s.stack,
        ]}
      >
        <View style={s.amountBox}>
          <Text style={s.meta}>
            {!order.synced ? (so ? "Qiyaas" : "Estimate") : so ? "Wadarta" : "Order total"}
          </Text>
          <Text style={s.amount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>
            {formatUSD(order.total_usd)}
          </Text>
        </View>
        <View style={s.buttons}>
          {trackable && (
            <GlassPressable
              style={[s.iconButton, !compact && { paddingHorizontal: 12 }]}
              accessibilityLabel={so ? "La soco dalabka" : "Track order"}
              onPress={onTrack}
            >
              <Truck size={18} color={COLORS.black} />
              {!compact && <Text style={s.cta}>{so ? "La soco" : "Track"}</Text>}
            </GlassPressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={open}
            style={({ pressed }) => [s.details, pressed && s.pressed, compact && { paddingHorizontal: 11 }]}
          >
            <GlassFace radius={25} tone={problem ? "peach" : "primary"} />
            <Text style={s.cta}>{so ? "Faahfaahin" : "Details"}</Text>
            {problem ? (
              <ArrowUpRight size={16} color={COLORS.black} />
            ) : (
              <ChevronRight size={16} color={COLORS.black} strokeWidth={2.6} />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  ticket: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 15,
    borderRadius: 24,
    shadowColor: "#713100",
    shadowOffset: { width: 0, height: 5 },
    shadowRadius: 14,
    shadowOpacity: 0.065,
    elevation: 2,
    marginBottom: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
    borderBottomWidth: 1,
    borderBottomColor: COLORS.gray100,
    paddingBottom: 12,
  },
  ref: { color: COLORS.black, fontFamily: FONTS.bold, fontSize: 15, letterSpacing: -0.35, flexShrink: 1 },
  date: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.textMuted },
  product: { flexDirection: "row", alignItems: "center", gap: 13, paddingVertical: 15 },
  cover: { width: 70, height: 70, borderRadius: 17, backgroundColor: COLORS.gray100, overflow: "hidden" },
  grow: { flex: 1, gap: 4 },
  name: { fontFamily: FONTS.semibold, fontSize: 15.5, letterSpacing: -0.34, color: COLORS.black },
  route: { flexDirection: "row", gap: 5, alignItems: "center" },
  routeText: { fontFamily: FONTS.medium, color: COLORS.textSecondary, fontSize: 12, flexShrink: 1 },
  meta: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.textSecondary },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusLabel: { fontFamily: FONTS.semibold, fontSize: 13, flexShrink: 1 },
  progress: { flexDirection: "row", gap: 4, marginTop: 9 },
  segment: { height: 5, flex: 1, borderRadius: 5, backgroundColor: COLORS.gray200 },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    justifyContent: "space-between",
    marginTop: 18,
  },
  stack: { flexDirection: "column", alignItems: "flex-start", gap: 12 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 8, maxWidth: "100%" },
  amountBox: { flexShrink: 1, gap: 2 },
  amount: { fontFamily: FONTS.bold, letterSpacing: -0.6, fontSize: 21, color: COLORS.black },
  iconButton: {
    minWidth: 44,
    flexDirection: "row",
    gap: 5,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  details: {
    flexDirection: "row",
    gap: 3,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 17,
    paddingVertical: 9,
    backgroundColor: COLORS.primary,
    minHeight: 44,
    borderRadius: 25,
    flexShrink: 1,
    shadowColor: COLORS.primaryDark,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cta: { fontFamily: FONTS.bold, fontSize: 13, color: COLORS.black, flexShrink: 1 },
  pressed: { opacity: 0.8 },
});
