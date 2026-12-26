import { StyleSheet, Text, View } from "react-native";
import { Check, CircleDot, Clock3 } from "lucide-react-native";
import { useI18n } from "@/lib/i18n";
import { buildOrderProgress } from "@/lib/orderProgress";
import { COLORS, FONTS } from "@/lib/theme";
import type { LocalOrder } from "@/db";

// The endpoint provides a current status, not a stream of dated carrier scans.
export function OrderInsights({ order }: { order: LocalOrder }) {
  const so = useI18n().locale === "so";
  const { events, current } = buildOrderProgress(order, so);
  const index = events.findIndex((e) => e.status === current);
  const next = events[index + 1];
  const upcoming =
    order.status === "pending"
      ? so
        ? "ChinaSuuq ayaa hubinaysa qiimaha iyo helitaanka alaabta."
        : "ChinaSuuq will check availability and pricing."
      : next?.status;

  return (
    <View style={s.panel}>
      <View style={s.phase}>
        <CircleDot size={18} color={COLORS.primaryDark} strokeWidth={2.4} />
        <Text style={s.current}>{current}</Text>
      </View>
      {events.length > 1 && (
        <View style={s.timeline} accessible={false}>
          {events.map((event, i) => (
            <View key={event.status} style={[s.step, i === events.length - 1 && s.last]}>
              <View style={[s.dot, event.done && s.done, i === index && s.ring]}>
                {event.done && i < index && <Check size={11} strokeWidth={3} color="white" />}
              </View>
              {i < events.length - 1 && <View style={[s.link, i < index && s.done]} />}
            </View>
          ))}
        </View>
      )}
      {upcoming && (
        <View style={s.phase}>
          <Clock3 size={15} color={COLORS.textSecondary} />
          <Text style={s.next}>
            <Text style={s.em}>{so ? "Xiga" : "Next"} · </Text>
            {upcoming}
          </Text>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  panel: {
    backgroundColor: COLORS.warmWhite,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  phase: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  current: {
    fontFamily: FONTS.bold,
    fontSize: 16,
    letterSpacing: -0.3,
    color: COLORS.black,
    flex: 1,
    lineHeight: 19,
  },
  timeline: { flexDirection: "row", alignItems: "center", marginVertical: 14 },
  step: { flex: 1, flexDirection: "row", alignItems: "center" },
  last: { flex: 0, flexBasis: 15 },
  dot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: COLORS.gray200,
    alignItems: "center",
    justifyContent: "center",
  },
  link: { flex: 1, height: 3, backgroundColor: COLORS.gray200 },
  done: { backgroundColor: COLORS.primary },
  ring: { backgroundColor: COLORS.white, borderWidth: 4, borderColor: COLORS.primary },
  next: { flex: 1, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: COLORS.textSecondary },
  em: { fontFamily: FONTS.semibold, color: COLORS.black },
});
