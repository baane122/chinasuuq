import { GlassPressable } from "@/components/ui/Glass";
import { ProfileIntro } from "@/components/profile/ProfileIntro";
import { OrderPhoto } from "@/components/orders/OrderTicket";
import { FadeIn } from "@/components/animations/FadeIn";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isStaffRole } from "@/lib/roles";
import { useRouter, useLocalSearchParams, useFocusEffect } from "expo-router";
import {
  ChevronDown,
  ChevronUp,
  Truck,
  MessageCircle,
  Calendar,
  MapPin,
  User,
  Phone,
  RefreshCw,
  XCircle,
  Lock,
} from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { Linking } from "react-native";
import { COLORS, SPACING, RADIUS, FONTS, WHATSAPP_LINK, whatsappOrderLink } from "@/lib/theme";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { useI18n } from "@/lib/i18n";
import { getOrderById, updateOrderStatus } from "@/db/index";
import type { LocalOrder, OrderLookupState } from "@/db/index";
import { useAuthStore } from "@/store/auth";
import { supabase } from "@/lib/supabase";
import { buildOrderProgress, paymentLabel } from "@/lib/orderProgress";

import { Timeline } from "@/components/orders/Timeline";

import { RouteErrorBoundary } from "@/components/ui/ErrorBoundary";

/** Queued (never-synced) orders carry a synthetic `local-…` id with no
 *  production row to check ownership against; anything that looks like a
 *  uuid must be verified against orders.user_id before it is rendered. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A paid order's detail screen is the one place the customer checks what they
 * bought, so it needs its own boundary: a throw while rendering the timeline or
 * the money block used to reach the root fallback and take the tab bar with it.
 * Wrapping the component (not one return) covers the loading, locked and error
 * renders too, and leaves what the screen shows on success untouched.
 */
export default function OrderDetailScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return (
    <RouteErrorBoundary>
      <OrderDetailScreenContent key={owner ?? "guest"} />
    </RouteErrorBoundary>
  );
}

function OrderDetailScreenContent() {
  const { locale } = useI18n();
  const so = locale === "so";
  const tt = (en: string, sm: string) => (so ? sm : en);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const authReady = useAuthStore((s) => s.initialized);
  const [order, setOrder] = useState<LocalOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [updating, setUpdating] = useState(false);
  // Ownership gate: this route loads by RAW id (getOrderById does not scope),
  // so a stranger reading an order UUID must not see the buyer's PII.
  const [roleChecked, setRoleChecked] = useState(false);
  const [isStaff, setIsStaff] = useState(false);
  const [locked, setLocked] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const orderRef = useRef<LocalOrder | null>(null);

  // Role resolution mirrors app/staff/marketplaces.tsx: the auth-store role is
  // the fast path, the profiles table is the authority.
  useEffect(() => {
    if (!authReady) return;
    let alive = true;
    (async () => {
      if (!user?.id) {
        if (alive) {
          setIsStaff(false);
          setRoleChecked(true);
        }
        return;
      }
      const storeRole = String(user.role ?? "");
      if (isStaffRole(storeRole)) {
        if (alive) {
          setIsStaff(true);
          setRoleChecked(true);
        }
        return;
      }
      try {
        const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
        const role = String((data as any)?.role ?? "");
        if (alive) setIsStaff(isStaffRole(role));
      } catch {
        if (alive) setIsStaff(false);
      } finally {
        if (alive) setRoleChecked(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [authReady, user?.id, user?.role]);

  const loadOrder = useCallback(async () => {
    if (!id || !authReady || !roleChecked) return;
    // Only show the full-screen spinner on a cold load; refocus refreshes are
    // silent so the visible order never flashes away. (A ref, not state,
    // keeps this callback stable — a new identity would re-run focus effects.)
    setLoading(orderRef.current === null);
    setLoadError(false);
    try {
      // Guests cannot open order details at all — the only data they could
      // reach is this device's own cache, which the orders list already shows.
      if (!user?.id) {
        orderRef.current = null;
        setOrder(null);
        setLocked(true);
        return;
      }
      const lookup: OrderLookupState = { readFailed: false };
      const data = await getOrderById(id, lookup);
      if (!data) {
        orderRef.current = null;
        setOrder(null);
        setLocked(false);
        // A read that could not reach the server is not "no such order":
        // surface the retry state instead of a false "Order Not Found" on a
        // paid order that exists on another device or with an admin.
        if (lookup.readFailed) setLoadError(true);
        return;
      }
      let allowed = isStaff;
      if (!allowed) {
        if (!UUID_RE.test(data.id)) {
          // Queued on this device, no production row yet — local provenance.
          allowed = true;
        } else {
          // Ask the server who owns it. RLS hides other users' rows, so a
          // visible row with a foreign user_id means this account may not
          // see this order.
          try {
            const { data: owner, error } = await supabase
              .from("orders")
              .select("user_id")
              .eq("id", data.id)
              .maybeSingle();
            if (error) throw error;
            allowed = !!owner && (owner as any).user_id === user.id;
          } catch {
            // Could not verify — surface a retry state, never the PII.
            if (orderRef.current === null) setLoadError(true);
            return;
          }
        }
      }
      orderRef.current = allowed ? data : null;
      setOrder(allowed ? data : null);
      setLocked(!allowed);
    } catch (e) {
      console.error("Failed to load order", e);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [id, authReady, roleChecked, user?.id, isStaff]);

  // Re-fetch every time the screen gains focus (status may have moved) and
  // whenever the auth/role gate resolves. useFocusEffect also runs on mount.
  useFocusEffect(
    useCallback(() => {
      void loadOrder();
    }, [loadOrder]),
  );

  const handleTrack = () => {
    router.push(`/orders/tracking?id=${order?.id || id}`);
  };

  const handleContactSupport = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!order) return;
    const url = whatsappOrderLink(
      order.synced
        ? `Question about order ${order.reference}`
        : `Question about an unsent saved cart ${order.reference}`,
    );
    Linking.openURL(url).catch(() => {
      Alert.alert(tt("Error", "Khalad"), tt("Could not open WhatsApp.", "WhatsApp lama furi karo."));
    });
  };

  const handleCancelOrder = () => {
    if (!order) return;
    if (order.status === "delivered" || order.status === "cancelled") {
      Alert.alert("Cannot cancel", "This order can no longer be cancelled.");
      return;
    }
    Alert.alert(
      tt("Cancel order?", "Jooji dalabka?"),
      order.synced
        ? tt("Request cancellation of this order?", "Ma rabtaa inaad joojiso dalabkan?")
        : tt("Remove this unsent order from the queue?", "Ma joojinaysaa dalabkan aan weli la dirin?"),
      [
        { text: tt("Keep order", "Hayso dalabka"), style: "cancel" },
        {
          text: tt("Cancel order", "Jooji dalabka"),
          style: "destructive",
          onPress: async () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            setUpdating(true);
            try {
              const res = await updateOrderStatus(order.id, "cancelled");
              if (!res.ok) {
                Alert.alert("Could not cancel", res.error || "Please try again.");
              } else if (!res.remote) {
                Alert.alert(
                  tt("Order cancelled", "Dalabka waa la joojiyay"),
                  tt(
                    "This order has been removed from your sending queue.",
                    "Dalabkan waa laga saaray liiska sugaya dirista.",
                  ),
                );
              }
              await loadOrder();
            } catch (e) {
              console.error("Cancel failed", e);
              Alert.alert(
                "Could not cancel",
                "The app hit an unexpected error while cancelling. Please try again, or contact support if it keeps failing.",
              );
            } finally {
              setUpdating(false);
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/orders">{tt("Loading...", "Soo dejin…")}</ScreenHeader>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError && !order) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/orders">{tt("Order", "Dalabka")}</ScreenHeader>
        <View style={styles.loadingContainer}>
          <Text style={styles.notFoundText}>
            We couldn't reach the server to load this order. Check your connection and try again.
          </Text>
          <GlassPressable
            tone="primary"
            style={({ pressed }) => [styles.primaryButtonSM, pressed && styles.primaryButtonPressed]}
            onPress={() => loadOrder()}
          >
            <Text style={styles.primaryButtonTextSmall}>{tt("Try again", "Isku day mar kale")}</Text>
          </GlassPressable>
        </View>
      </SafeAreaView>
    );
  }

  if (locked) {
    // Owner check failed (or guest) — deliberately vague so the screen never
    // confirms whether the UUID exists.
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/orders">{tt("Not available", "Lama heli karo")}</ScreenHeader>
        <View style={styles.loadingContainer}>
          <Lock size={36} color={COLORS.textMuted} style={{ marginBottom: SPACING.md }} />
          <Text style={styles.notFoundText}>
            {tt("This order isn't available on your account.", "Dalabkan lagama heli karo akoonkaaga.")}
          </Text>
          <GlassPressable
            tone="primary"
            style={({ pressed }) => [styles.primaryButtonSM, pressed && styles.primaryButtonPressed]}
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/orders"))}
          >
            <Text style={styles.primaryButtonTextSmall}>{tt("Go Back", "Dib u noqo")}</Text>
          </GlassPressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/(tabs)/orders">{tt("Order Not Found", "Dalabka lama helin")}</ScreenHeader>
        <View style={styles.loadingContainer}>
          <Text style={styles.notFoundText}>
            {tt("This order could not be found.", "Dalabkan lama helin.")}
          </Text>
          <View style={styles.retryActions}>
            <GlassPressable
              tone="primary"
              style={({ pressed }) => [styles.primaryButtonSM, pressed && styles.primaryButtonPressed]}
              onPress={() => loadOrder()}
            >
              <Text style={styles.primaryButtonTextSmall}>{tt("Try again", "Isku day mar kale")}</Text>
            </GlassPressable>
            <GlassPressable
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.secondaryButtonPressed]}
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/orders"))}
            >
              <Text style={styles.secondaryButtonText}>{tt("Go Back", "Dib u noqo")}</Text>
            </GlassPressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const needsReview = !order.synced && !!order.sync_issue && order.status !== "cancelled";
  const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
  const { events: timeline, current: statusLabel } = buildOrderProgress(order, so);

  return (
    <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/(tabs)/orders">{tt("Order details", "Faahfaahinta dalabka")}</ScreenHeader>
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.section}>
          <ProfileIntro
            art={
              !order.synced || order.status === "cancelled"
                ? "receipt"
                : order.shipping_method === "air"
                  ? "air"
                  : "shipping"
            }
            title={statusLabel}
            detail={order.reference}
          />
          {timeline.length > 1 && (
            <>
              <GlassPressable
                accessibilityState={{ expanded: showHistory }}
                style={styles.history}
                onPress={() => setShowHistory((open) => !open)}
              >
                <Truck color={COLORS.primaryDark} size={18} />
                <Text style={styles.historyLabel}>{tt("Order progress", "Socodka dalabka")}</Text>
                {showHistory ? (
                  <ChevronUp color={COLORS.black} size={17} />
                ) : (
                  <ChevronDown color={COLORS.black} size={17} />
                )}
              </GlassPressable>
              {showHistory && (
                <FadeIn style={styles.expanded}>
                  <Timeline events={timeline} currentStatus={statusLabel} />
                </FadeIn>
              )}
            </>
          )}
        </View>
        {needsReview && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{tt("Review cart", "Hubi dambiisha")}</Text>
            <Text style={styles.notFoundText}>
              {order.sync_issue === "price_changed"
                ? tt(
                    "Review the latest prices and check your orders before ordering again. This draft is saved and no payment is due.",
                    "Dib u hubi qiimaha iyo dalabyadaada ka hor dalab cusub. Dambiisha waa la kaydiyey. Lacag lagama rabo.",
                  )
                : tt(
                    "This saved cart was not submitted because merchandise was below $150 after server pricing. Your selections are kept below. Reopen the products at current prices and add enough goods before placing a new order. No payment is requested.",
                    "Dambiishan lama dirin sababtoo ah qiimaha alaabtu wuxuu ka hooseeyay $150. Alaabtii aad dooratay hoos ayay ku kaydsan tahay. Dib u fur alaabta qiimaha hadda jira oo ku dar alaab ku filan ka hor dalab cusub. Lacag laguma weydiin.",
                  )}
            </Text>
            <GlassPressable
              tone="primary"
              style={styles.primaryButtonSM}
              onPress={() => router.push("/cart")}
            >
              <Text style={styles.primaryButtonTextSmall}>
                {tt("Open current basket", "Fur dambiisha hadda")}
              </Text>
            </GlassPressable>
          </View>
        )}
        {/* Order Items */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {tt("Items", "Alaabta")} ({itemCount})
          </Text>
          {order.items.map((item) => (
            <View key={item.id} style={styles.itemRow}>
              <OrderPhoto item={item} size={62} />
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={3}>
                  {item.product_name}
                </Text>
                <Text style={styles.itemQty}>
                  {tt("Qty", "Tirada")} {item.quantity}
                  {item.variant ? " · " + item.variant : ""}
                </Text>
                {needsReview && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: "/search", params: { q: item.product_name } })}
                  >
                    <Text style={{ color: COLORS.primary, fontFamily: FONTS.semibold, marginTop: 5 }}>
                      {tt("Find item again", "Mar kale raadi")}
                    </Text>
                  </Pressable>
                )}
                <Text style={styles.itemPrice}>
                  ${(item.line_total_usd ?? item.price_usd * item.quantity).toFixed(2)}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Payment Summary */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {needsReview
              ? tt("Saved estimate • not payable", "Qiyaastii kaydsanayd • lama bixinayo")
              : tt("Payment Summary", "Soo koobidda lacagta")}
          </Text>
          <View style={styles.summaryCard}>
            {order.subtotal_usd != null && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{tt("Goods", "Alaabta")}</Text>
                <Text style={styles.summaryValue}>${Number(order.subtotal_usd).toFixed(2)}</Text>
              </View>
            )}
            {!!order.service_fee_usd && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>{tt("Service fee", "Khidmadda adeegga")}</Text>
                <Text style={styles.summaryValue}>${Number(order.service_fee_usd).toFixed(2)}</Text>
              </View>
            )}
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Text style={styles.summaryTotalLabel}>{tt("Total", "Wadarta")}</Text>
              <Text style={styles.summaryTotalValue}>${Number(order.total_usd).toFixed(2)}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{tt("Payment", "Lacag bixinta")}</Text>
              <Text
                style={[
                  styles.paidValue,
                  !["paid", "confirmed"].includes(order.payment_status) && { color: COLORS.gray700 },
                ]}
              >
                {PAYMENT_METHOD_LABELS[order.payment_method] || order.payment_method}
                {order.payment_method ? " · " : ""}
                {paymentLabel(order.payment_status, so)}
              </Text>
            </View>
          </View>
        </View>

        {/* Shipping Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{tt("Shipping Information", "Macluumaadka rarka")}</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Truck size={18} color={COLORS.primary} />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>{tt("Method", "Habka")}</Text>
                <Text style={styles.infoValue}>
                  {order.shipping_method === "air"
                    ? tt("Air freight", "Rar diyaaradeed")
                    : tt("Sea freight", "Rar badeed")}
                </Text>
              </View>
            </View>
            {!!order.recipient_name && (
              <View style={styles.infoRow}>
                <User size={18} color={COLORS.primary} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>{tt("Recipient", "Qofka qaadanaya")}</Text>
                  <Text style={styles.infoValue}>{order.recipient_name}</Text>
                </View>
              </View>
            )}
            {!!order.phone && (
              <View style={styles.infoRow}>
                <Phone size={18} color={COLORS.primary} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>{tt("Phone", "Telefoonka")}</Text>
                  <Text style={styles.infoValue}>{order.phone}</Text>
                </View>
              </View>
            )}
            <View style={styles.infoRow}>
              <MapPin size={18} color={COLORS.primary} />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>{tt("Address", "Cinwaanka")}</Text>
                <Text style={styles.infoValue}>
                  {[order.city, order.address].filter(Boolean).join(", ") || "—"}
                </Text>
              </View>
            </View>
            <View style={styles.infoRow}>
              <Calendar size={18} color={COLORS.primary} />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>{tt("Order Date", "Taariikhda dalabka")}</Text>
                <Text style={styles.infoValue}>
                  {new Date(order.created_at).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actions}>
          {order.synced && (
            <GlassPressable
              tone="primary"
              style={({ pressed }) => [styles.primaryButton, pressed && styles.primaryButtonPressed]}
              onPress={handleTrack}
            >
              <Truck size={18} color={COLORS.black} />
              <Text style={styles.primaryButtonText}>{tt("Track Shipment", "La soco rarka")}</Text>
            </GlassPressable>
          )}

          {/* Owner-or-staff only: reaching this render already passed the
              ownership gate above, `!locked` keeps that explicit. */}
          {!locked && order && order.status !== "delivered" && order.status !== "cancelled" ? (
            <GlassPressable
              tone="peach"
              style={({ pressed }) => [
                styles.updateButton,
                pressed && styles.updateButtonPressed,
                updating && styles.buttonDisabled,
              ]}
              onPress={handleCancelOrder}
              disabled={updating}
            >
              {updating ? (
                <ActivityIndicator size="small" color={COLORS.error} />
              ) : (
                <XCircle size={18} color={COLORS.error} />
              )}
              <Text style={[styles.updateButtonText, { color: COLORS.error }]}>
                {updating ? tt("Cancelling…", "La joojinayo…") : tt("Cancel order", "Jooji dalabka")}
              </Text>
            </GlassPressable>
          ) : null}

          <View style={styles.secondaryButtons}>
            <GlassPressable
              style={({ pressed }) => [styles.secondaryButton, pressed && styles.secondaryButtonPressed]}
              onPress={handleContactSupport}
            >
              <MessageCircle size={18} color={COLORS.success} />
              <Text style={[styles.secondaryButtonText, { color: COLORS.success }]}>
                {tt("Contact Support", "La xiriir taageerada")}
              </Text>
            </GlassPressable>
          </View>
        </View>

        <View style={styles.bottomPadding} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  loadingContainer: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    padding: SPACING.lg,
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  notFoundText: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: SPACING.lg,
    textAlign: "center",
  },
  history: {
    borderRadius: 22,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    flexDirection: "row",
    gap: 9,
  },
  historyLabel: { flex: 1, fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  expanded: { paddingHorizontal: 12, paddingTop: 12 },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", flex: 1 },
  section: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl },
  sectionTitle: {
    fontSize: 17,
    letterSpacing: -0.4,
    fontWeight: "600",
    color: COLORS.black,
    marginBottom: SPACING.md,
    fontFamily: FONTS.semibold,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  itemInfo: { flex: 1, marginRight: SPACING.sm, marginLeft: SPACING.md },
  itemName: { fontSize: 14, fontWeight: "500", color: COLORS.black, fontFamily: FONTS.medium },
  itemQty: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4, fontFamily: FONTS.regular },
  itemPrice: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: "600",
    color: COLORS.black,
    fontFamily: FONTS.semibold,
  },
  summaryCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: SPACING.sm },
  summaryLabel: {
    fontSize: 14,
    color: COLORS.textSecondary,
    fontFamily: FONTS.regular,
    flex: 1,
    marginRight: SPACING.sm,
  },
  summaryValue: { fontSize: 14, color: COLORS.black, fontFamily: FONTS.medium },
  summaryDivider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.md },
  summaryTotalLabel: {
    flex: 1,
    marginRight: SPACING.sm,
    fontSize: 15,
    fontWeight: "600",
    color: COLORS.black,
    fontFamily: FONTS.semibold,
  },
  summaryTotalValue: { fontSize: 20, fontWeight: "700", color: COLORS.primaryDark, fontFamily: FONTS.bold },
  paidValue: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.success,
    fontFamily: FONTS.semibold,
  },
  infoCard: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  infoRow: { flexDirection: "row", alignItems: "flex-start", paddingVertical: SPACING.sm },
  infoContent: { flex: 1, marginLeft: SPACING.md },
  infoLabel: { fontSize: 12, color: COLORS.textMuted, fontFamily: FONTS.regular },
  infoValue: {
    fontSize: 14,
    color: COLORS.black,
    fontWeight: "500",
    marginTop: 2,
    fontFamily: FONTS.medium,
  },
  actions: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.xl },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.xl,
    paddingVertical: SPACING.lg,
    minHeight: 52,
  },
  primaryButtonPressed: { opacity: 0.8 },
  primaryButtonText: {
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.black,
    fontSize: 16,
    fontWeight: "600",
    marginLeft: SPACING.sm,
    fontFamily: FONTS.semibold,
  },
  retryActions: { width: "100%", maxWidth: 380, gap: SPACING.md },
  primaryButtonSM: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.xl,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    minHeight: 48,
    justifyContent: "center",
  },
  primaryButtonTextSmall: {
    color: COLORS.black,
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
    fontFamily: FONTS.semibold,
  },
  updateButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.softOrange,
    borderRadius: RADIUS.xl,
    paddingVertical: SPACING.lg,
    minHeight: 52,
    marginTop: SPACING.md,
  },
  updateButtonPressed: { opacity: 0.8 },
  updateButtonText: {
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: "600",
    marginLeft: SPACING.sm,
    fontFamily: FONTS.semibold,
  },
  buttonDisabled: { opacity: 0.5 },
  secondaryButtons: { flexDirection: "row", marginTop: SPACING.md, gap: SPACING.md },
  secondaryButton: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    paddingVertical: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.primary,
    minHeight: 48,
  },
  secondaryButtonPressed: { opacity: 0.7 },
  secondaryButtonText: {
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: "600",
    marginLeft: SPACING.sm,
    fontFamily: FONTS.semibold,
  },
  bottomPadding: { height: SPACING.xxl },
});
