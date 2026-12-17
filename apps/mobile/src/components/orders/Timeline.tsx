import { StyleSheet, Text, View } from "react-native";
import { Check } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";

export type TimelineEvent = { status: string; done: boolean };

export function Timeline({ events, currentStatus }: { events: TimelineEvent[]; currentStatus: string }) {
  const { locale } = useI18n();
  const so = locale === "so";
  return (
    <View style={styles.container}>
      {events.map(({status, done}, index) => {
        const current = status === currentStatus;
        const next = events[index + 1];
        const state = current ? (so ? "Hadda" : "Current") : done ? (so ? "Dhammaatay" : "Completed") : (so ? "La sugayo" : "Pending");
        return (
          <View key={status} style={styles.row} accessible accessibilityLabel={status + ", " + state}>
            <View style={styles.track}>
              {next && <View style={[styles.line, next.done && styles.lineDone]} />}
              <View style={[styles.dot, done && styles.complete, current && styles.now]}>
                {done && !current && <Check size={12} color={COLORS.white} strokeWidth={3} />}
              </View>
            </View>
            <View style={[styles.content, current && styles.active]}>
              <Text style={[styles.status, done && styles.doneLabel, current && styles.bold]}>{status}</Text>
              {current && <Text style={styles.current}>{state}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 2 },
  row: { flexDirection: "row", minHeight: 42, alignItems: "stretch" },
  track: { width: 26, alignItems: "center", justifyContent: "center" },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.white, borderColor: COLORS.gray300 },
  complete: { backgroundColor: COLORS.darkSurface, borderColor: COLORS.darkSurface },
  now: { backgroundColor: COLORS.primary, borderColor: COLORS.softOrange, borderWidth: 4, width: 22, height: 22, borderRadius: 11 },
  line: { position: "absolute", top: "50%", height: "100%", width: 2, backgroundColor: COLORS.gray200 },
  lineDone: { backgroundColor: COLORS.darkSurface },
  content: { flex: 1, marginLeft: 6, padding: 10, gap: 6, alignItems: "center", flexDirection: "row", borderRadius: 11 },
  active: { backgroundColor: COLORS.softOrange },
  status: { flex: 1, fontSize: 14, lineHeight: 20, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  doneLabel: { color: COLORS.black },
  bold: { fontFamily: FONTS.bold, color: COLORS.black },
  current: { fontFamily: FONTS.semibold, fontSize: 12, color: "#A03604" },
});
