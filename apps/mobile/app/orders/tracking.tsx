import { GlassPressable } from "@/components/ui/Glass";
import { useAuthStore } from "@/store/auth";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Alert,
  Keyboard,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import {
  Search,
  Package,
  Plane,
  Ship,
  MessageCircle,
  MapPin,
  RefreshCw,
} from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { LinearGradient } from "expo-linear-gradient";
import { FadeIn } from "@/components/animations/FadeIn";
import { WHATSAPP_NUMBER, formatUSD } from "@/lib/utils";
import { buildOrderProgress } from "@/lib/orderProgress";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { useI18n } from "@/lib/i18n";
import { getOrders, getOrderById } from "@/db/index";
import type { LocalOrder, OrderLookupState } from "@/db/index";
import { Timeline } from "@/components/orders/Timeline";
import { ErrorState } from "@/components/ui/ErrorState";

const TRACKING_IMG = require("../../assets/screens/tracking.webp");

function TrackingArt() {
  return (
    <View style={styles.hero} accessible={false}>
      <Image source={TRACKING_IMG} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" />
      <LinearGradient colors={["#FFFCF800", "#FFFCF8E6"]} style={styles.haze} />
    </View>
  );
}

export default function TrackingScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  const { locale, t } = useI18n();
  if (!owner) return <SafeAreaView style={styles.container}>
    <ScreenHeader fallback="/(tabs)/orders">{t("orders.track")}</ScreenHeader>
    <ScrollView style={styles.content} contentContainerStyle={styles.guest}>
      <FadeIn>
        <TrackingArt />
        <View style={[styles.card, styles.overlap]}>
          <SignInPrompt title={t("orders.signInTitle")} detail={locale === "so" ? "Soo gal si aad ula socoto dalabkaaga." : "Sign in to track an order on your account."} />
        </View>
      </FadeIn>
    </ScrollView>
  </SafeAreaView>;
  return <TrackingScreenContent key={owner} />;
}

function TrackingScreenContent() {
  const { t, locale } = useI18n();
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 390 || fontScale > 1.1;
  const [focused, setFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [order, setOrder] = useState<LocalOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [notFound, setNotFound] = useState(false);
  // "We could not check" — kept separate from `notFound` on purpose. This
  // screen is opened straight from orders/[id] for a PAID order, so a read that
  // failed must never be drawn as "Order Not Found": that tells the customer
  // they lost an order that exists, and the next move becomes a support ticket.
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // The latest lookup owns the screen. Refresh follows the last submitted
  // reference, even when this route was opened on a different order.
  const request = React.useRef(0);
  const lastQuery = React.useRef("");
  const lookupOrder = React.useCallback(async (query: string, mode: "initial" | "search" | "refresh") => {
    if (!query) return;
    const token = ++request.current;
    lastQuery.current = query;
    setLoading(mode === "initial");
    setSearching(mode === "search");
    setRefreshing(mode === "refresh");
    setNotFound(false);
    setLoadFailed(false);
    if (mode !== "refresh") setOrder(null);
    try {
      const lookup: OrderLookupState = { readFailed: false };
      const data = await getOrderById(query, lookup) ??
        (await getOrders()).find(o => o.reference.toLowerCase() === query.toLowerCase()) ?? null;
      if (token !== request.current) return;
      setOrder(data);
      if (!data && lookup.readFailed) setLoadFailed(true);
      else if (!data) setNotFound(true);
    } catch {
      if (token === request.current) setLoadFailed(true);
    } finally {
      if (token === request.current) {
        setLoading(false);
        setSearching(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (id) void lookupOrder(id, "initial");
    return () => { request.current++; };
  }, [id, lookupOrder]);
  const handleSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;
    Keyboard.dismiss();
    void lookupOrder(/^cs/i.test(query) ? query.toUpperCase() : query, "search");
  };
  const onRefresh = () => void lookupOrder(lastQuery.current, "refresh");
  const retryLoad = () => void lookupOrder(lastQuery.current, "initial");
  const progress = order ? buildOrderProgress(order, locale === "so") : null;

  const empty = !order && !loading && !notFound && !loadFailed && !searching && !id;
  const canTrack = !!searchQuery.trim() && !searching;
  const Transport = order?.shipping_method === "air" ? Plane : Ship;
  const referenceLabel = tt("Order reference", "Tixraaca dalabka");

  function contactSupport(reference?: string) {
    const text = reference
      ? tt(`Hello ChinaSuuq, could you check the status of order ${reference}?`,
          `Salaan ChinaSuuq, fadlan ii hubi xaaladda dalabka ${reference}.`)
      : tt("Hello ChinaSuuq, I need help finding my order.",
          "Salaan ChinaSuuq, iga caawiya inaan helo dalabkayga.");
    Linking.openURL(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`).catch(() => {
      Alert.alert(tt("WhatsApp is not available.", "WhatsApp lama heli karo."),
        tt(`Message us at +${WHATSAPP_NUMBER} on WhatsApp.`,
          `WhatsApp noogu soo qor +${WHATSAPP_NUMBER}.`));
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/(tabs)/orders"
        action={order && !loading ? (
          <GlassPressable style={styles.refresh} accessibilityRole="button" disabled={refreshing}
            accessibilityLabel={tt("Refresh status", "Cusboonaysii xaaladda")} onPress={onRefresh}>
            {refreshing ? <ActivityIndicator color={COLORS.primaryDark}/> : <RefreshCw size={19} color={COLORS.black}/>}
          </GlassPressable>
        ) : undefined}>
        {t("orders.track")}
      </ScreenHeader>
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={lastQuery.current ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh}
            tintColor={COLORS.primary} colors={[COLORS.primary]}/>
        ) : undefined}
      >
        <View>
          {empty && <TrackingArt />}
          <View style={[styles.card, styles.searchBox, empty && styles.overlap]}>
            {empty && (
              <Text style={styles.heading} accessibilityRole="header">
                {tt("Where’s my order?", "Xaggee ayuu dalabkaygu marayaa?")}
              </Text>
            )}
            <View style={[styles.controls, stacked && styles.stack]}>
              <View style={[styles.inputFrame, stacked && styles.stackedInput, focused && styles.focused]}>
                <Search size={19} color={focused ? COLORS.primaryDark : COLORS.textMuted}/>
                <TextInput
                  style={styles.input} placeholder={referenceLabel} accessibilityLabel={referenceLabel}
                  autoCapitalize="characters" autoCorrect={false} spellCheck={false}
                  clearButtonMode="while-editing" placeholderTextColor={COLORS.textMuted}
                  value={searchQuery} onChangeText={text => {
                    setSearchQuery(text);
                    setNotFound(false);
                    setLoadFailed(false);
                  }}
                  onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                  onSubmitEditing={handleSearch} returnKeyType="search"
                />
              </View>
              <GlassPressable tone="primary" style={[styles.track, !canTrack && styles.disabled]}
                onPress={handleSearch} accessibilityRole="button" disabled={!canTrack}
                accessibilityLabel={t("orders.track")} accessibilityState={{ disabled: !canTrack, busy: searching }}>
                {searching ? <ActivityIndicator color={COLORS.black}/> :
                  <Text style={styles.actionText}>{stacked ? t("orders.track") : tt("Track", "Raac")}</Text>}
              </GlassPressable>
            </View>
            {empty && (
              <Text style={styles.help}>
                {tt("Find the reference on your order confirmation or in My Orders.",
                  "Tixraaca ka eeg xaqiijinta dalabka ama qaybta Dalabyadayda.")}
              </Text>
            )}
          </View>
        </View>
        {loading && <View style={styles.center}>
          <ActivityIndicator color={COLORS.primary}/>
          <Text style={styles.help} accessibilityLiveRegion="polite">{tt("Checking order…", "Dalabka ayaa la hubinayaa…")}</Text>
        </View>}
        {loadFailed && !loading && (
          <ErrorState kind="network" title={tt("Couldn’t check this order", "Dalabka lama hubin karin")}
            body={tt("Check your connection and try again.", "Hubi internetkaaga oo mar kale isku day.")}
            onRetry={retryLoad} retryLabel={tt("Try again", "Isku day mar kale")}/>
        )}
        {notFound && !loading && !order && (
          <View style={[styles.card, styles.center]}>
            <View style={styles.symbol}><Package color={COLORS.primaryDark} size={24}/></View>
            <Text style={styles.section} accessibilityLiveRegion="polite">
              {tt("Order not found", "Dalabka lama helin")}
            </Text>
            <Text style={[styles.help, styles.centerText]}>
              {tt("Check your reference or ask us for help.", "Hubi tixraaca ama caawimaad na weydii.")}
            </Text>
          </View>
        )}
        {order && progress && !loading && (
          <FadeIn style={styles.result} key={order.id}>
            <View style={styles.card}>
              <LinearGradient colors={["#FFF8F0", "#FFE6CE"]} start={{x:0,y:0}} end={{x:1,y:1}}
                style={styles.banner}>
                <View style={styles.pair}>
                  <View style={styles.symbol}><Transport color={COLORS.primaryDark} size={24}/></View>
                  <View style={styles.grow}>
                    <Text selectable style={styles.reference}>{order.reference}</Text>
                    <Text style={styles.heading} accessibilityLiveRegion="polite">{progress.current}</Text>
                  </View>
                </View>
                <View style={styles.route}>
                  <Text style={styles.method}>{order.shipping_method === "air"
                    ? tt("Air freight", "Rar diyaaradeed") : tt("Sea freight", "Rar badeed")}</Text>
                  {!!order.city && <View style={styles.city}>
                    <MapPin size={15} color={COLORS.primaryDark}/>
                    <Text style={styles.method}>{order.city}</Text>
                  </View>}
                </View>
              </LinearGradient>
              <View style={styles.facts}>
                <View style={styles.fact}>
                  <Text style={styles.help}>{tt("Items", "Alaabta")}</Text>
                  <Text style={styles.value}>
                    {order.items.length ? order.items.reduce((s, i) => s + i.quantity, 0) : "—"}
                  </Text>
                </View>
                <View style={styles.fact}>
                  <Text style={styles.help}>{tt("Order total", "Wadarta dalabka")}</Text>
                  <Text style={styles.value}>{formatUSD(order.total_usd)}</Text>
                </View>
              </View>
            </View>
            <View style={[styles.card, styles.timeline]}>
              <Text style={styles.section} accessibilityRole="header">{tt("Order progress", "Socodka dalabka")}</Text>
              <Timeline events={progress.events} currentStatus={progress.current} />
            </View>
          </FadeIn>
        )}
        {(order || notFound) && !loading && (
          <GlassPressable style={styles.support} accessibilityRole="button" onPress={() => contactSupport(order?.reference)}>
            <MessageCircle size={19} color="#126537"/>
            <Text style={styles.actionText}>{tt("WhatsApp support", "Nagala xiriir WhatsApp")}</Text>
          </GlassPressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  content: { flex: 1, width: "100%", maxWidth: 650, alignSelf: "center" },
  body: { padding: SPACING.lg, gap: 14, paddingBottom: 30 },
  guest: { padding: SPACING.lg, paddingBottom: 32 },
  hero: { aspectRatio: 1.85, maxHeight: 230, width: "100%", overflow: "hidden", borderRadius: RADIUS.xxl, backgroundColor: COLORS.softOrange },
  haze: { position: "absolute", bottom: 0, width: "100%", height: "32%" },
  overlap: { marginTop: -23, marginHorizontal: 5 },
  card: { borderRadius: RADIUS.xxl, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white,
    overflow: "hidden", boxShadow: "0 5px 16px rgba(94, 53, 26, 0.045)" },
  searchBox: { padding: 15, gap: 14 },
  controls: { flexDirection: "row", gap: 9 },
  stack: { flexDirection: "column" },
  inputFrame: { flexGrow: 1, flexBasis: 0, flexDirection: "row", alignItems: "center", gap: 9,
    minHeight: 52, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.lg,
    paddingHorizontal: 13, backgroundColor: COLORS.warmWhite },
  stackedInput: { flexBasis: "auto", flexGrow: 0 },
  focused: { borderColor: COLORS.primary, backgroundColor: COLORS.white },
  input: { flex: 1, minWidth: 0, minHeight: 50, paddingVertical: 10, fontFamily: FONTS.medium, fontSize: 16, color: COLORS.black },
  track: { borderRadius: RADIUS.lg, minWidth: 82, minHeight: 52, alignItems: "center",
    justifyContent: "center", paddingVertical: 12, paddingHorizontal: 14, backgroundColor: COLORS.primary },
  disabled: { opacity: 0.58 },
  actionText: { flexShrink: 1, color: COLORS.black, fontFamily: FONTS.bold, fontSize: 15, textAlign: "center" },
  refresh: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  center: { alignItems: "center", padding: SPACING.xxl, gap: 10 },
  centerText: { textAlign: "center" },
  heading: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 21, letterSpacing: -0.55 },
  section: { color: COLORS.black, fontSize: 18, fontFamily: FONTS.bold, letterSpacing: -0.35 },
  help: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.textSecondary },
  result: { gap: 14 },
  banner: { padding: SPACING.lg, gap: 15 },
  pair: { flexDirection: "row", alignItems: "center", gap: 12 },
  symbol: { backgroundColor: COLORS.white, width: 46, height: 46, borderRadius: RADIUS.lg, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0, gap: 3 },
  reference: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.primaryDark },
  route: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
    borderTopWidth: 1, borderColor: "#F6D5B8", paddingTop: 12, gap: 8 },
  method: { fontFamily: FONTS.semibold, fontSize: 14, color: COLORS.black, flexShrink: 1 },
  city: { flexDirection: "row", gap: 5, alignItems: "center", flexShrink: 1 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 12, padding: SPACING.lg },
  fact: { flexGrow: 1, flexBasis: 110, gap: 3 },
  value: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 18, letterSpacing: -0.4 },
  timeline: { padding: SPACING.lg, gap: 12 },
  support: { alignItems: "center", justifyContent: "center", gap: 9, flexDirection: "row", padding: 14,
    backgroundColor: COLORS.white, borderColor: COLORS.border, borderWidth: 1, borderRadius: RADIUS.lg, minHeight: 52 },
});
