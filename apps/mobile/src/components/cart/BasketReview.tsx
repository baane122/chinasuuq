import { GlassPressable } from "@/components/ui/Glass";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Linking, Modal, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { QuoteArtwork } from "./QuoteArtwork";
import { supabase } from "@/lib/supabase";
import { ChevronDown, FileText, MapPin, MessageCircle, Image as ImageIcon, Plane, Ship, X } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { DESTINATIONS, SERVICE_TIERS, type Destination, type FreightMode } from "@/lib/basketPricing";
import { basketLink, PAYMENT_METHODS, paymentLabel, publishedBasketCopy, requestPayment, type BasketReview } from "@/lib/basketReview";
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
      <GlassPressable accessibilityRole="button" accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)} style={s.city}>
        <MapPin color={COLORS.primary} size={18} />
        <Text style={[s.bold, s.grow]}>{city}</Text>
        <ChevronDown size={18} color={COLORS.textSecondary} />
      </GlassPressable>
      {open && <View style={s.picker}>
        {DESTINATIONS.map(value => (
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
      {rows.slice(0, short ? 1 : 2).map(([label, amount]) => (
        <View key={label} style={s.line}>
          <Text style={[s.grow, s.label]}>{label}</Text>
          <Text style={s.bold}>{amount}</Text>
        </View>
      ))}
      {basket.kind !== "invalid" && <View style={s.bands}>
        {SERVICE_TIERS.map(tier => {
          const active = basket.kind === "ready" && basket.percent === tier.percent;
          return <View key={tier.percent} style={[s.band, active && s.selected]}>
            <Text style={[s.bold, active && s.accent]}>{tier.percent}%</Text>
            <Text style={[s.range, active && s.accent]}>{tier.label}</Text>
          </View>;
        })}
      </View>}
      {!!review.subtotalWithFee && <View style={[s.line,s.total]}>
        <Text style={s.bold}>{so ? "Ka hor rarista" : "Before freight"}</Text>
        <Text style={s.title}>{review.subtotalWithFee}</Text>
      </View>}
      {!short && rows.slice(2, freight === null ? 3 : 4).map(([label,amount]) => (
        <View key={label} style={s.line}>
          <Text style={[s.grow,s.label]}>{label}</Text>
          <Text style={s.bold}>{amount}</Text>
        </View>
      ))}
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
  const { lines, so } = review;
  const l = (en: string, somali: string) => so ? somali : en;
  const reduced = usePrefersReduceMotion();
  const [busy, setBusy] = useState<"pdf" | "chat" | "image" | null>(null);
  const lock = useRef(false);
  const [reference] = useState(() => "WA-" + generateOrderRef().replace(/^CS-/, ""));
  const [published, setPublished] = useState<unknown>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    void (async () => {
      try {
        const { data } = await supabase.from("whatsapp_templates").select("value")
          .eq("key","templates_v1").abortSignal(controller.signal).maybeSingle();
        if (!controller.signal.aborted) setPublished(data?.value);
      } catch { /* Default text stays available offline. */ }
      finally { clearTimeout(timer); }
    })();
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);
  const link = useMemo(() => basketLink(review, reference, publishedBasketCopy(published, so)),
    [review, reference, published, so]);
  const artwork = useRef<React.ComponentRef<typeof View>>(null);
  const [pixels, setPixels] = useState(0);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const onSettled = useCallback((id: string) => {
    setSettled(prev => prev.has(id) ? prev : new Set([...prev, id]));
  }, []);
  const ready = lines.every(line => settled.has(line.id)) && pixels > 0;
  // The native snapshot is a single bitmap. Hand larger baskets to the
  // paginated photo PDF instead of dropping rows or exhausting device memory.
  const useImage = Platform.OS !== "web" && lines.length <= 9 && pixels < 7_000_000;

  async function handoff(action: "pdf" | "chat" | "image") {
    if (lock.current) return;
    lock.current = true;
    setBusy(action);
    try {
      if (action === "image") {
        if (!ready || !artwork.current) return;
        const [shot, sharing] = await Promise.all([import("react-native-view-shot"), import("expo-sharing")]);
        if (!await sharing.isAvailableAsync()) throw new Error("Sharing unavailable");
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        if (!artwork.current) return;
        const uri = await shot.captureRef(artwork.current, { format:"png", result:"tmpfile" });
        try {
          await sharing.shareAsync(uri, { mimeType:"image/png", UTI:"public.png", dialogTitle:"ChinaSuuq · " + reference });
        } finally {
          // Android can hand the URI to a target after the chooser closes.
          setTimeout(() => shot.releaseCapture(uri), 120000);
        }
      } else if (action === "pdf") await shareBasketPdf(review, reference);
      else await Linking.openURL(link.url);
    } catch {
      Alert.alert(l("Couldn’t share", "Wadaagistu ma shaqayn"),
        action === "image" ? l("Try the photo PDF or the text message.", "Isku day PDF-ka sawirrada leh ama farriinta qoraalka ah.")
          : action === "pdf" ? l("Try again or open the WhatsApp message instead.", "Isku day mar kale ama fur farriinta WhatsApp.")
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
          <Text style={[s.headline,s.grow]} accessibilityRole="header">{l("Share your basket", "Wadaag dambiisha")}</Text>
          <GlassPressable accessibilityRole="button" accessibilityLabel={l("Close", "Xir")} onPress={onClose} style={s.close}>
            <X size={20} color={COLORS.black} />
          </GlassPressable>
        </View>
        <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false} removeClippedSubviews={false}>
          <View style={{marginBottom:12}} onLayout={({nativeEvent:{layout}}) => setPixels(layout.width * layout.height * PixelRatio.get() ** 2)}>
            <QuoteArtwork review={review} reference={reference} ref={artwork} onSettled={onSettled}/>
          </View>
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
            <Text style={s.hint}>{l("Choose WhatsApp in the share sheet, then select ChinaSuuq. You decide when to send.",
              "Liiska wadaagista ka dooro WhatsApp, kadibna ChinaSuuq. Adiga ayaa diraya.")}</Text>
            <Text selectable style={s.label}>+{WHATSAPP_NUMBER}</Text>
            {link.shortened && <Text style={s.hint}>{l("The text is shortened. The PDF includes the full list.",
              "Qoraalka waa la soo gaabiyey. PDF-ka waxaa ku jira liiska oo dhan.")}</Text>}
          </View>
        </ScrollView>
        <View style={s.actions}>
          {useImage && <GlassPressable tone="whatsapp" accessibilityRole="button" style={[s.action,s.open]}
            disabled={!!busy || !ready} accessibilityState={{busy:busy==="image" || !ready,disabled:!!busy || !ready}}
            onPress={() => handoff("image")}>
            {busy === "image" || !ready ? <ActivityIndicator color={COLORS.black}/> : <ImageIcon size={19} color={COLORS.black}/>}
            <Text style={s.bold}>{!ready ? l("Preparing photos…","Sawirrada ayaa la diyaarinayaa…") : l("Share image · WhatsApp","Wadaag sawirka · WhatsApp")}</Text>
          </GlassPressable>}
          <View style={s.twins}>
            <GlassPressable tone={useImage ? "clear" : "peach"} accessibilityRole="button" style={[s.action,s.pdf]} disabled={!!busy}
              accessibilityState={{ busy: busy === "pdf", disabled: !!busy }} onPress={() => handoff("pdf")}>
              {busy === "pdf" ? <ActivityIndicator color={COLORS.primary} /> : <FileText size={18} color={COLORS.primary} />}
              <Text style={s.buttonText}>{Platform.OS === "web" ? l("Print or save PDF", "Daabac ama kaydi PDF") : l("Share PDF", "Wadaag PDF")}</Text>
            </GlassPressable>
            <GlassPressable accessibilityRole="button" style={[s.action,s.pdf]} disabled={!!busy}
              accessibilityState={{ busy: busy === "chat", disabled: !!busy }} onPress={() => handoff("chat")}>
              {busy === "chat" ? <ActivityIndicator color={COLORS.black} /> : <MessageCircle size={18} color="#13653D" />}
              <Text style={s.buttonText}>{l("WhatsApp text", "Qoraal WhatsApp")}</Text>
            </GlassPressable>
          </View>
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


  line: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "space-between", flexWrap: "wrap" },
  total: { borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 11 },
  actions: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border, gap: 8 },
  action: { minHeight: 48, padding: 12, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  bands: { flexDirection:"row", flexWrap:"wrap", gap:5, marginVertical:3 },
  band: { flexGrow:1, flexBasis:82, backgroundColor:COLORS.warmWhite, paddingVertical:9, paddingHorizontal:3, alignItems:"center", borderRadius:12, borderWidth:1, borderColor:COLORS.border, gap:4 },
  range: { fontFamily:FONTS.medium, fontSize:10, textAlign:"center", color:COLORS.textSecondary },
  accent: { color:"#943B00" },
  twins: { flexDirection:"row", gap:8 },
  buttonText: { flexShrink:1, fontFamily:FONTS.semibold, fontSize:14, textAlign:"center", color:COLORS.black },
  pdf: { flex:1, paddingHorizontal:6, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  open: { backgroundColor: COLORS.whatsapp, minHeight:52 },
});
