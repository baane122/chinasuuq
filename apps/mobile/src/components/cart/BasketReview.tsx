import { useWhatsAppTemplates } from "@/api/useWhatsAppTemplates";
import React, { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { ChevronDown, FileText, MapPin, MessageCircle, Package, Plane, Ship, X } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { DESTINATIONS, reviewedCheckout, type Destination, type FreightMode } from "@/lib/basketPricing";
import { basketLink, PAYMENT_METHODS, paymentLabel, requestPayment, type BasketReview } from "@/lib/basketReview";
import { shareBasketPdf } from "@/lib/basketPdf";
import { generateOrderRef, WHATSAPP_NUMBER } from "@/lib/utils";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";

export function DeliveryPicker({ review, onCity, onMode }: {
  review: BasketReview;
  onCity: (value: Destination) => void;
  onMode: (mode: FreightMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const { city, mode, so } = review;
  return (
    <View style={s.card}>
      <Text style={s.title}>{so ? "Gaarsiinta" : "Delivery"}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)} style={s.city}>
        <MapPin color={COLORS.primary} size={18} />
        <Text style={[s.bold, s.grow]}>{city}</Text>
        <ChevronDown size={18} color={COLORS.textSecondary} />
      </Pressable>
      {open && <View style={s.picker}>
        {DESTINATIONS.filter(city => reviewedCheckout || city !== "Djibouti City").map(value => (
          <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: value === city }}
            onPress={() => { onCity(value); setOpen(false); }}
            style={[s.option, city === value && s.selected]}>
            <Text style={s.label}>{value}</Text>
          </Pressable>
        ))}
      </View>}
      <View style={s.choices}>
        {(["air", "sea"] as const).map(value => {
          const Icon = value === "air" ? Plane : Ship;
          return (
            <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: mode === value }}
              style={[s.choice, mode === value && s.selected]} onPress={() => onMode(value)}>
              <Icon size={18} color={mode === value ? COLORS.primary : COLORS.textSecondary} />
              <Text style={s.bold}>{value === "air" ? so ? "Diyaarad" : "Air" : so ? "Bad" : "Sea"}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function BasketFigures({ review }: { review: BasketReview }) {
  const { rows, so, freight, mode, notice, basket } = review;
  const short = basket.kind === "short";
  return (
    <View style={s.card}>
      {rows.map(([label, amount], i) => {
        const last = i === rows.length - 1;
        if (short && i > 0) return null;
        return (
          <View key={label} style={[s.line, last && s.total]}>
            <Text style={[s.grow, last ? s.bold : s.label]}>{label}</Text>
            <Text style={last ? s.title : s.bold}>{amount}</Text>
          </View>
        );
      })}
      <Text style={s.hint}>{notice}</Text>
      {!short && freight === null && (
        <Text style={s.hint}>
          {mode === "sea"
            ? so ? "Rarista badda waxaa lagu qiimeeyaa mugga." : "Sea freight needs a volume quote."
            : so ? "Codso qiimaha rarista kadib hubinta miisaanka iyo jidka." : "Request a freight quote to confirm weight, route and eligibility."}
        </Text>
      )}
    </View>
  );
}

export function BasketReviewSheet({ review: draft, onClose, paymentMethod }: {
  review: BasketReview;
  onClose: () => void;
  paymentMethod?: string;
}) {
  const [preference, setPreference] = useState("");
  const review = useMemo(() => requestPayment(draft, paymentMethod || preference), [draft, paymentMethod, preference]);
  const { lines, city, method, title, note, so } = review;
  const l = (en: string, somali: string) => so ? somali : en;
  const reduced = usePrefersReduceMotion();
  const [busy, setBusy] = useState<"pdf" | "chat" | null>(null);
  const lock = useRef(false);
  const [reference] = useState(() => "WA-" + generateOrderRef().replace(/^CS-/, ""));
  const { basketTemplate } = useWhatsAppTemplates(so ? "so" : "en");
  const link = useMemo(() => basketLink(review, reference, basketTemplate), [review, reference, basketTemplate]);

  async function handoff(action: "pdf" | "chat") {
    if (lock.current) return;
    lock.current = true;
    setBusy(action);
    try {
      if (action === "pdf") await shareBasketPdf(review, reference);
      else await Linking.openURL(link.url);
    } catch {
      Alert.alert(l("Couldn’t share", "Wadaagistu ma shaqayn"),
        action === "pdf" ? l("Try again or open the WhatsApp message instead.", "Isku day mar kale ama fur farriinta WhatsApp.")
          : l("Message us on WhatsApp at +", "Nagala soo xiriir WhatsApp +") + WHATSAPP_NUMBER);
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  return (
    <Modal visible animationType={reduced ? "none" : "slide"} onRequestClose={onClose}
      presentationStyle="pageSheet">
      <SafeAreaView style={s.screen}>
        <View style={s.header}>
          <View style={s.grow}>
            <Text style={s.headline} accessibilityRole="header">{title}</Text>
            <Text style={s.hint}>{reference} · {city} · {method}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={l("Close", "Xir")} onPress={onClose} style={s.close}>
            <X size={20} color={COLORS.black} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
          <View style={s.card}>
            {lines.map(line => (
              <View key={line.id} style={s.product}>
                {line.image ? (
                  <Image source={{ uri: line.image }} contentFit="contain" style={s.photo}
                    accessible={false} cachePolicy="memory-disk" />
                ) : (
                  <View style={s.photo}><Package size={22} color={COLORS.primary} /></View>
                )}
                <View style={s.grow}>
                  <Text style={s.bold}>{line.title}</Text>
                  <Text style={s.hint}>{[line.source, line.variant].filter(Boolean).join(" · ")}</Text>
                  <View style={s.line}>
                    <Text style={s.label}>{line.quantity} × {line.each}</Text>
                    <Text style={s.bold}>{line.amount}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
          <BasketFigures review={review} />
          {!paymentMethod && <View style={s.card}>
            <Text style={s.title}>{l("Payment preference", "Habka lacag bixinta")}</Text>
            <Text style={s.hint}>{l("Optional. Staff confirm availability. No payment is taken.",
              "Waa ikhtiyaar. Shaqaalaha ayaa xaqiijinaya. Lacag lagama jarayo.")}</Text>
            <View style={s.picker}>
              {PAYMENT_METHODS.filter(o => o.id !== "whatsapp" && o.id !== "bank").map(o => (
                <Pressable key={o.id} accessibilityRole="button" accessibilityState={{ selected: o.id === preference }}
                  style={[s.option, o.id === preference && s.selected]} disabled={!!busy}
                  onPress={() => setPreference(o.id === preference ? "" : o.id)}>
                  <Text style={o.id === preference ? s.bold : s.label}>{paymentLabel(o.id, so)}</Text>
                </Pressable>
              ))}
            </View>
          </View>}
          <View style={s.card}>
            <Text style={s.bold}>{note}</Text>
            <Text style={s.hint}>
              {l("You send the message yourself. Share the PDF separately with ChinaSuuq on WhatsApp.",
                "Adiga ayaa diraya farriinta. PDF-ka si gaar ah ugu dir ChinaSuuq WhatsApp.")}
            </Text>
            <Text selectable style={s.label}>+{WHATSAPP_NUMBER}</Text>
            {link.shortened && <Text style={s.hint}>{l("The message is shortened. Share the PDF for the full list.",
              "Farriinta waa la soo gaabiyey. Liiska oo dhan ku dir PDF.")}</Text>}
          </View>
        </ScrollView>
        <View style={s.actions}>
          <Pressable accessibilityRole="button" style={[s.action, s.pdf]} disabled={!!busy}
            accessibilityState={{ busy: busy === "pdf", disabled: !!busy }} onPress={() => handoff("pdf")}>
            {busy === "pdf" ? <ActivityIndicator color={COLORS.primary} /> : <FileText size={18} color={COLORS.primary} />}
            <Text style={s.bold}>{Platform.OS === "web" ? l("Print or save PDF", "Daabac ama kaydi PDF") : l("Share PDF", "Wadaag PDF")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={[s.action, s.open]} disabled={!!busy}
            accessibilityState={{ busy: busy === "chat", disabled: !!busy }} onPress={() => handoff("chat")}>
            {busy === "chat" ? <ActivityIndicator color={COLORS.black} /> : <MessageCircle size={19} color={COLORS.black} />}
            <Text style={s.bold}>{l("Open WhatsApp", "Fur WhatsApp")}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: { flexDirection: "row", alignItems: "center", padding: 18, gap: 12 },
  headline: { fontFamily: FONTS.bold, fontSize: 24, color: COLORS.black, letterSpacing: -0.8 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.softOrange, alignItems: "center", justifyContent: "center" },
  body: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingBottom: 16 },
  card: { padding: 16, marginBottom: 12, borderRadius: 20, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, gap: 9 },
  city: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 46, paddingHorizontal: 12, backgroundColor: COLORS.warmWhite, borderColor: COLORS.border, borderWidth: 1, borderRadius: 13 },
  picker: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  option: { borderRadius: 12, padding: 12, minHeight: 44, borderWidth: 1, borderColor: COLORS.border },
  choices: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 46, gap: 7, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 13 },
  selected: { backgroundColor: COLORS.primaryBg, borderColor: "#FFB275" },
  title: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.black, letterSpacing: -0.4 },
  label: { fontFamily: FONTS.medium, color: COLORS.textSecondary, fontSize: 14 },
  bold: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 15, flexShrink: 1, letterSpacing: -0.2 },
  hint: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.textSecondary, lineHeight: 19 },
  grow: { flex: 1, gap: 4 },
  product: { flexDirection: "row", gap: 12, alignItems: "center", paddingVertical: 5 },
  photo: { width: 64, height: 64, backgroundColor: COLORS.warmWhite, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "space-between", flexWrap: "wrap" },
  total: { borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 11 },
  actions: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border, gap: 8 },
  action: { minHeight: 48, padding: 12, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  pdf: { borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  open: { backgroundColor: COLORS.primary },
});
