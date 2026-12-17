import { StyleSheet, Text, View } from "react-native";
import { useI18n } from "@/lib/i18n";
import { buildOrderProgress, paymentLabel } from "@/lib/orderProgress";
import { COLORS, FONTS, RADIUS, SPACING } from "@/lib/theme";
import type { LocalOrder } from "@/db";

// No scan feed exists for these orders. Reflect the confirmed order stage
// and payment independently, using the same model as the full receipt.
export function OrderInsights({ order }: { order: LocalOrder }) {
  const so = useI18n().locale === "so";
  const { events, current } = buildOrderProgress(order, so);
  const next = events[events.findIndex((e) => e.status === current) + 1];
  return (
    <View style={styles.container}>
      <Text style={styles.status}>{current}</Text>
      <View style={styles.track}>
        {events.map((event) => (
          <View key={event.status} style={[
            styles.segment,
            event.done && styles.done,
            event.status === current && styles.current,
          ]} />
        ))}
      </View>
      {next && <Text style={styles.detail}>{so ? "Xiga" : "Next"} · {next.status}</Text>}
      <Text style={styles.detail}>{so ? "Lacag bixinta" : "Payment"} · {paymentLabel(order.payment_status, so)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: COLORS.warmWhite, padding: SPACING.md, borderRadius: RADIUS.md, gap: 5 },
  status: { fontSize: 17, fontFamily: FONTS.bold, color: COLORS.black },
  track: { flexDirection: "row", gap: 4, marginVertical: SPACING.sm },
  segment: { flex: 1, height: 5, backgroundColor: COLORS.gray200, borderRadius: 3 },
  done: { backgroundColor: COLORS.darkSurface },
  current: { backgroundColor: COLORS.primary },
  detail: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18, color: COLORS.textSecondary },
});
