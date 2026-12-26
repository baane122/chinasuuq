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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import {
  Search,
  Package,
  Truck,
  MessageCircle,
  MapPin,
  Calendar,
} from "lucide-react-native";
import { COLORS, SPACING, RADIUS, FONTS, whatsappOrderLink } from "@/lib/theme";
import { WHATSAPP_NUMBER } from "@/lib/utils";
import { buildOrderProgress } from "@/lib/orderProgress";
import { SignInPrompt } from "@/components/ui/SignInPrompt";
import { useI18n } from "@/lib/i18n";
import { getOrders, getOrderById } from "@/db/index";
import type { LocalOrder, OrderLookupState } from "@/db/index";
import { Timeline } from "@/components/orders/Timeline";
import { ErrorState } from "@/components/ui/ErrorState";

const TRACKING_IMG = require("../../assets/screens/tracking.webp");

export default function TrackingScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  const { locale, t } = useI18n();
  if (!owner) return <SafeAreaView style={styles.container}>
    <ScreenHeader fallback="/(tabs)/orders">{t("orders.track")}</ScreenHeader>
    <SignInPrompt title={t("orders.signInTitle")} detail={locale === "so" ? "Soo gal si aad ula socoto dalabkaaga." : "Sign in to track an order on your account."} />
  </SafeAreaView>;
  return <TrackingScreenContent key={owner} />;
}

function TrackingScreenContent() {
  const { t, locale } = useI18n();
  const tt = (en: string, so: string) => (locale === "en" ? en : so);
  const { id } = useLocalSearchParams<{ id?: string }>();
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
    if (query) void lookupOrder(/^cs/i.test(query) ? query.toUpperCase() : query, "search");
  };
  const onRefresh = () => void lookupOrder(lastQuery.current, "refresh");
  const retryLoad = () => void lookupOrder(lastQuery.current, "initial");
  const progress = order ? buildOrderProgress(order, locale === "so") : null;

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <ScreenHeader fallback="/(tabs)/orders">{t("orders.track")}</ScreenHeader>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        {/* Search Input */}
        <View style={styles.searchContainer}>
          <View style={styles.searchInputContainer}>
            <Search size={18} color={COLORS.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder={tt("Order reference", "Tixraaca dalabka")}
              accessibilityLabel={tt("Order reference", "Tixraaca dalabka")} autoCapitalize="characters" autoCorrect={false}
              placeholderTextColor={COLORS.textMuted}
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setNotFound(false);
                // A new question replaces the last answer, including a read
                // that failed — the error card must not linger over fresh text.
                setLoadFailed(false);
              }}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
            />
          </View>
          <GlassPressable tone="primary"
            style={({ pressed }) => [
              styles.searchButton,
              pressed && styles.searchButtonPressed,
              (searching || !searchQuery.trim()) && styles.buttonDisabled,
            ]}
            onPress={handleSearch}
            accessibilityRole="button" disabled={searching || !searchQuery.trim()}
          >
            {searching ? (
              <ActivityIndicator size="small" color={COLORS.black} />
            ) : (
              <Text style={styles.searchButtonText}>{tt("Track", "Raac")}</Text>
            )}
          </GlassPressable>
        </View>

        {/* Loading */}
        {loading && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.primary} />
          </View>
        )}

        {/* The read failed: an unknown answer, never drawn as a missing order. */}
        {loadFailed && !loading && (
          <View style={styles.errorWrap}>
            <ErrorState
              kind="network"
              body={tt(
                "We couldn't reach the server to load this order. Check your connection and try again.",
                "Hubi isku xirka internetka kadibna isku day mar kale."
              )}
              onRetry={retryLoad}
              retryLabel={tt("Try again", "Isku day mar kale")}
            />
          </View>
        )}

        {/* Not Found */}
        {notFound && !loading && !order && (
          <View style={styles.notFoundContainer}>
            <Package size={48} color={COLORS.gray300} />
            <Text style={styles.notFoundTitle}>{tt("Order Not Found", "Dalabka lama helin")}</Text>
            <Text style={styles.notFoundText}>
              {tt("Check the reference or contact support.", "Hubi tixraaca ama la xiriir taageerada.")}
            </Text>
          </View>
        )}

        {/* Order Summary Card */}
        {order && progress && !loading && (
          <>
            <View style={styles.summaryCard}>
              <View style={styles.summaryHeader}>
                <Package size={24} color={COLORS.primary} />
                <View style={styles.summaryInfo}>
                  <Text style={styles.summaryReference}>
                    {order.reference}
                  </Text>
                  <Text style={styles.summaryMethod}>
                    {order.shipping_method === "air" ? tt("Air freight", "Rar diyaaradeed") : tt("Sea freight", "Rar badeed")}
                  </Text>
                </View>
              </View>
              <View style={styles.summaryDetails}>
                <View style={styles.summaryDetailItem}>
                  <Text style={styles.summaryDetailLabel}>{tt("Items", "Alaabta")}</Text>
                  <Text style={styles.summaryDetailValue}>
                    {order.items.reduce((s, i) => s + i.quantity, 0)}
                  </Text>
                </View>
                <View style={styles.summaryDividerV} />
                <View style={styles.summaryDetailItem}>
                  <Text style={styles.summaryDetailLabel}>{tt("Total", "Wadarta")}</Text>
                  <Text style={styles.summaryDetailValue}>
                    ${order.total_usd.toFixed(2)}
                  </Text>
                </View>
                <View style={styles.summaryDividerV} />
                <View style={styles.summaryDetailItem}>
                  <Text style={styles.summaryDetailLabel}>{tt("Status", "Xaaladda")}</Text>
                  <Text style={[styles.summaryDetailValue, { color: COLORS.primary }]}>
                    {progress.current}
                  </Text>
                </View>
              </View>
            </View>

            {/* Timeline */}
            <View style={styles.timelineSection}>
              <Text style={styles.sectionTitle}>{tt("Tracking Timeline", "Socodka dalabka")}</Text>
              <Timeline
                events={progress.events}
                currentStatus={progress.current}
              />
            </View>

            {/* Contact Support */}
            <View style={styles.actions}>
              <GlassPressable tone="primary"
                style={({ pressed }) => [
                  styles.supportButton,
                  pressed && styles.supportButtonPressed,
                ]}
                onPress={() => {
                  // Open WhatsApp support with the order reference so the team has context
                  const ref = order?.reference;
                  const url = whatsappOrderLink(
                    ref ? `Tracking question for order ${ref}` : "Tracking question"
                  );
                  // Static Linking (it was dynamically re-imported here) and a
                  // visible failure path: a swallowed catch left the customer
                  // tapping a dead button. Show the number so they can still
                  // reach support.
                  Linking.openURL(url).catch(() => {
                    Alert.alert(
                      tt("WhatsApp is not available.", "WhatsApp lama heli karo."),
                      tt(
                        `Message us directly at ${WHATSAPP_NUMBER} on WhatsApp.`,
                        `Naga soo farriin tooska ah ${WHATSAPP_NUMBER} WhatsApp.`
                      )
                    );
                  });
                }}
              >
                <MessageCircle size={18} color={COLORS.black} />
                <Text style={styles.supportButtonText}>{tt("Contact Support", "La xiriir taageerada")}</Text>
              </GlassPressable>
            </View>
          </>
        )}

        {/* Empty state when no id provided and no search yet */}
        {!order && !loading && !notFound && !loadFailed && !searching && !id && (
          <View style={styles.emptyState}>
            <Image source={TRACKING_IMG} style={styles.emptyImg} contentFit="contain" transition={150} />
            <Text style={styles.emptyTitle}>{tt("Track Your Order", "La soco dalabkaaga")}</Text>
            <Text style={styles.emptySubtitle}>
              {tt("Enter your reference to see the latest order status.", "Geli tixraaca si aad u aragto xaaladda dalabka.")}
            </Text>
          </View>
        )}

        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", flex: 1 },
  searchContainer: {
    flexDirection: "row",
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    gap: SPACING.sm,
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    minHeight: 48,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: COLORS.black, marginLeft: SPACING.sm, fontFamily: FONTS.regular },
  searchButton: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.xl,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  searchButtonPressed: { opacity: 0.8 },
  searchButtonText: { color: COLORS.black, fontSize: 15, fontWeight: "600", fontFamily: FONTS.semibold },
  buttonDisabled: { opacity: 0.5 },
  loadingContainer: { paddingVertical: SPACING.xxxl * 2, alignItems: "center" },
  // ErrorState brings its own card; this only keeps it off the screen edges.
  errorWrap: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg },
  notFoundContainer: { alignItems: "center", paddingTop: SPACING.xxxl * 2, paddingHorizontal: SPACING.lg },
  notFoundTitle: { fontSize: 18, fontFamily: FONTS.semibold, color: COLORS.black, marginTop: SPACING.lg, marginBottom: SPACING.sm },
  notFoundText: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center", fontFamily: FONTS.regular },
  summaryCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryHeader: { flexDirection: "row", alignItems: "center", marginBottom: SPACING.lg },
  summaryInfo: { flex: 1, marginLeft: SPACING.md },
  summaryReference: { fontSize: 18, fontWeight: "700", color: COLORS.black, fontFamily: FONTS.bold },
  summaryMethod: { fontSize: 14, color: COLORS.textSecondary, marginTop: 2, fontFamily: FONTS.regular },
  summaryDetails: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.warmWhite,
    borderRadius: RADIUS.sm,
    padding: SPACING.md,
  },
  summaryDetailItem: { flex: 1, alignItems: "center" },
  summaryDetailLabel: { textAlign: "center", fontSize: 12, color: COLORS.textMuted, fontFamily: FONTS.regular },
  summaryDetailValue: { textAlign: "center", fontSize: 14, fontWeight: "600", color: COLORS.black, marginTop: 4, fontFamily: FONTS.semibold },
  summaryDividerV: { width: 1, height: 32, backgroundColor: COLORS.border },
  timelineSection: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl },
  sectionTitle: { fontSize: 16, fontWeight: "600", color: COLORS.black, marginBottom: SPACING.lg, fontFamily: FONTS.semibold },
  actions: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl },
  supportButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.lg,
    minHeight: 52,
  },
  supportButtonPressed: { opacity: 0.8 },
  supportButtonText: { flexShrink: 1, textAlign: "center", color: COLORS.black, fontSize: 16, fontWeight: "600", marginLeft: SPACING.sm, fontFamily: FONTS.semibold },
  emptyState: { alignItems: "center", paddingTop: SPACING.xxl, paddingHorizontal: SPACING.lg },
  emptyImg: { width: "65%", maxWidth: 220, aspectRatio: 1, borderRadius: RADIUS.xxl, marginBottom: SPACING.lg },
  emptyTitle: { fontSize: 18, fontFamily: FONTS.semibold, color: COLORS.black, marginTop: SPACING.lg, marginBottom: SPACING.sm },
  emptySubtitle: { fontSize: 14, color: COLORS.textSecondary, textAlign: "center", fontFamily: FONTS.regular },
  bottomPadding: { height: SPACING.xxl },
});