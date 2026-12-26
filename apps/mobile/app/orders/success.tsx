import { OrderPhoto } from "@/components/orders/OrderTicket";
import { TabWash } from "@/components/home/TabCanvas";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { GlassPressable } from "@/components/ui/Glass";
import { useAuthStore } from "@/store/auth";
import React, { useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Animated,
  Easing,
  Alert,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { CheckCircle2, Truck, MessageCircle, Package, ArrowRight } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { whatsappOrderLink } from "@/lib/theme";
import { formatUSD, WHATSAPP_NUMBER } from "@/lib/utils";
import { Linking } from "react-native";
import { Image } from "expo-image";

const SUCCESS_IMG = require("../../assets/icons/receipt.webp");
import { getOrders, getOrderById } from "@/db";
import type { LocalOrder } from "@/db";

export default function OrderSuccessScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <OrderSuccessScreenContent key={owner ?? "guest"} />;
}

function OrderSuccessScreenContent() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const { locale } = useI18n();
  const [order, setOrder] = React.useState<LocalOrder | null>(null);
  const [lookupFailed, setLookupFailed] = React.useState(false);
  const reduced = usePrefersReduceMotion();
  const scale = React.useRef(new Animated.Value(0.4)).current;
  const opacity = React.useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }
    const opening = Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 6, useNativeDriver: true }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 600,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    opening.start();
    return () => opening.stop();
  }, [reduced, scale, opacity]);
  // Checkout owns the cart mutation. Reopening an old receipt is read-only.
  useEffect(() => {
    setOrder(null);
    setLookupFailed(!params.id);
    let cancelled = false;
    (async () => {
      if (!params.id) return;
      try {
        const all = await getOrders();
        if (cancelled) return;
        const found =
          all.find((o) => o.id === params.id || o.local_id === params.id) ??
          (await getOrderById(params.id));
        if (cancelled) return;
        if (found) setOrder(found);
        else setLookupFailed(true);
      } catch {
        // A failed read is not "no order": say so instead of rendering nothing.
        if (!cancelled) setLookupFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  const cancelled = order?.status === "cancelled";
  const needsReview = !!order?.sync_issue && !order.synced && !cancelled;
  const serverSubtotal = Number(order?.subtotal_usd) || 0;
  const serverFee = Number(order?.service_fee_usd) || 0;
  return (
    <SafeAreaView style={styles.container}>
      <TabWash />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {!order && !lookupFailed && <ActivityIndicator color={COLORS.primary} size="large" />}
        {cancelled && (
          <Text style={styles.title}>
            {locale === "so" ? "Dalabkii waa la joojiyay" : "Order cancelled"}
          </Text>
        )}
        {order?.synced && !cancelled && (
          <>
            <Animated.View style={[styles.successCircle, { transform: [{ scale }], opacity }]}>
              <Image source={SUCCESS_IMG} style={styles.successImage} contentFit="contain" />
            </Animated.View>

            <Text style={styles.title}>
              {locale === "en" ? "Order placed!" : "Dalabka waa la sameeyay!"}
            </Text>
            <Text style={styles.subtitle}>
              {locale === "en"
                ? "We've received your order. Our team will reach out on WhatsApp to confirm details and arrange payment."
                : "Waxaan helnay dalabkaaga. Kooxdayadu waxay kula soo xiriiri doonaan WhatsApp si ay u xaqiijiyaan faahfaahinta."}
            </Text>
          </>
        )}
        {order ? (
          <View style={styles.detailCard}>
            {!!order.items.length && (
              <View style={styles.photos}>
                {order.items.slice(0, 3).map((item) => (
                  <OrderPhoto key={item.id} item={item} size={48} />
                ))}
                {order.items.length > 3 && (
                  <Text style={styles.detailLabel}>+{order.items.length - 3}</Text>
                )}
              </View>
            )}
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{locale === "en" ? "Reference" : "Tixraac"}</Text>
              <Text style={styles.detailValue}>{order.reference}</Text>
            </View>
            <View style={styles.detailDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{locale === "en" ? "Items" : "Alaabta"}</Text>
              <Text style={styles.detailValue}>
                {order.items.reduce((total, item) => total + Number(item.quantity), 0)}
              </Text>
            </View>
            <View style={styles.detailDivider} />
            {Number(order.subtotal_usd) > 0 ? (
              <>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>
                    {locale === "en" ? "Goods subtotal" : "Wadarta alaabta"}
                  </Text>
                  <Text style={styles.detailValue}>{formatUSD(serverSubtotal)}</Text>
                </View>
                <View style={styles.detailDivider} />
              </>
            ) : null}
            {serverFee > 0 ? (
              <>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>
                    {locale === "en" ? "Service fee" : "Khidmadda adeegga"}
                  </Text>
                  <Text style={styles.detailValue}>{formatUSD(serverFee)}</Text>
                </View>
                <View style={styles.detailDivider} />
              </>
            ) : null}
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>
                {needsReview
                  ? locale === "en"
                    ? "Saved estimate"
                    : "Qiyaastii kaydsanayd"
                  : locale === "en"
                    ? "Total"
                    : "Wadarta"}
              </Text>
              <Text style={[styles.detailValue, styles.total]}>
                {/* For a stored order createOrder replaced this preview with
                    the server's money echo from submit_mobile_order. */}
                {formatUSD(Number(order.total_usd) > 0 ? Number(order.total_usd) : 0)}
              </Text>
            </View>
            <View style={styles.detailDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{locale === "en" ? "Shipping" : "Rarka"}</Text>
              <Text style={styles.detailValue}>
                {order.shipping_method === "sea"
                  ? locale === "so"
                    ? "Bad"
                    : "Sea"
                  : locale === "so"
                    ? "Cir"
                    : "Air"}
              </Text>
            </View>
            <View style={styles.detailDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{locale === "en" ? "City" : "Magaalada"}</Text>
              <Text style={styles.detailValue}>{order.city || "—"}</Text>
            </View>
          </View>
        ) : null}

        {/* The receipt read failed or the id is unknown: the order may still be
            fine, so say we could not load it rather than showing nothing. */}
        {!order && lookupFailed ? (
          <View style={styles.queuedCard}>
            <Text style={styles.queuedTitle}>
              {locale === "en" ? "We could not load this receipt" : "Ma aanu soo qaadan karin rasiidkan"}
            </Text>
            <Text style={styles.queuedText}>
              {locale === "en"
                ? "Check My Orders before trying again, or send us your reference on WhatsApp."
                : "Hubi Dalabyadayda ka hor intaadan mar kale isku dayin, ama noogu soo qor WhatsApp."}
            </Text>
          </View>
        ) : null}

        {/* An order taken while offline or as a guest lives only on this device
            until syncPendingOrders() can push it, and the admin cannot see it
            before then. Say so instead of implying it arrived. */}
        {order && !order.synced && !cancelled ? (
          <View style={styles.queuedCard}>
            <Text style={styles.queuedTitle}>
              {needsReview
                ? locale === "en"
                  ? "Review cart"
                  : "Hubi dambiisha"
                : locale === "en"
                  ? "Saved on this device"
                  : "Waxaa lagu kaydiyay qalabkan"}
            </Text>
            <Text style={styles.queuedText}>
              {needsReview
                ? order?.sync_issue === "price_changed"
                  ? locale === "en"
                    ? "This draft needs a new price review. Check your saved items and current orders. No payment is due."
                    : "Qiimaha dambiisha dib u hubi. Eeg alaabta kaydsan iyo dalabyadaada. Lacag lagama rabo."
                  : locale === "en"
                    ? "Your saved cart is below the $150 merchandise minimum. It was not sent and will not retry automatically. Review your saved selections; no payment is due."
                    : "Dambiisha kaydsan waxay ka yar tahay $150. Lama dirin, si toos ahna looma diri doono. Hubi alaabtii aad dooratay; lacag lagama rabo."
                : locale === "en"
                  ? "Your order has not reached us yet. Stay signed in and open My Orders when you are online to send it. Signing out clears unsent orders."
                  : "Weli ma aanan helin dalabkaaga. Markaad internet hesho fur Dalabyadayda si aad u dirto. Haddii aad ka baxdo akoonka, dalabka aan la dirin wuu tirmayaa."}
            </Text>
          </View>
        ) : null}

        {/* What happens next */}
        {order?.synced && !cancelled && (
          <View style={styles.nextCard}>
            <Text style={styles.nextTitle}>
              {locale === "en" ? "What happens next?" : "Maxaa dhacaya kadib?"}
            </Text>
            <View style={styles.nextStep}>
              <View style={[styles.stepBadge, { backgroundColor: COLORS.primaryBg }]}>
                <MessageCircle size={16} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {locale === "en" ? "WhatsApp confirmation" : "Xaqiijinta WhatsApp"}
                </Text>
                <Text style={styles.stepDesc}>
                  {locale === "en"
                    ? "Our team will confirm your order and payment details on WhatsApp."
                    : "Kooxdayadu waxay WhatsApp kaaga xaqiijin doontaa dalabka iyo lacag bixinta."}
                </Text>
              </View>
            </View>
            <View style={styles.nextStep}>
              <View style={[styles.stepBadge, { backgroundColor: COLORS.successBg }]}>
                <Package size={16} color={COLORS.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {locale === "en" ? "Sourcing & quality check" : "Raadinta & hubinta tayada"}
                </Text>
                <Text style={styles.stepDesc}>
                  {locale === "en"
                    ? "We find the supplier, inspect the goods, and pack securely."
                    : "Waxaan helaynaa iibiyaha, hubinnaa alaabta, oo aan u xirxirnaa si ammaan ah."}
                </Text>
              </View>
            </View>
            <View style={styles.nextStep}>
              <View style={[styles.stepBadge, { backgroundColor: "#EFF6FF" }]}>
                <Truck size={16} color={COLORS.info} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {locale === "en" ? "Shipping & delivery" : "Rarka & gaarsiinta"}
                </Text>
                <Text style={styles.stepDesc}>
                  {locale === "en"
                    ? "Track every step from China to your door in the Orders tab."
                    : "Raadraac tallaabo kasta Shiinaha ilaa albaabkaaga tab-ka Dalabka."}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* CTAs */}
        <View style={styles.actions}>
          <GlassPressable
            tone="primary"
            accessibilityRole="button"
            style={styles.primaryBtn}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              if (order) router.push(`/orders/${order.id}`);
              else router.push("/(tabs)/orders");
            }}
          >
            <Text style={styles.primaryText}>
              {needsReview
                ? locale === "so"
                  ? "Hubi dambiisha"
                  : "Review cart"
                : order
                  ? locale === "so"
                    ? "Eeg dalabka"
                    : "View order"
                  : locale === "so"
                    ? "Dalabyadayda"
                    : "My orders"}
            </Text>
            <ArrowRight size={18} color={COLORS.black} />
          </GlassPressable>

          <GlassPressable
            accessibilityRole="button"
            style={styles.secondaryBtn}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.replace("/(tabs)/markets");
            }}
          >
            <Text style={styles.secondaryText}>
              {locale === "en" ? "Keep shopping" : "Sii wad iibsiga"}
            </Text>
          </GlassPressable>

          <GlassPressable
            accessibilityRole="button"
            style={styles.whatsappBtn}
            onPress={() => {
              // openURL rejects when WhatsApp is absent — show the number so
              // the customer can still reach support instead of ignoring it.
              Linking.openURL(
                whatsappOrderLink(
                  `${order?.synced ? "Order" : "Unsent saved cart"} ${order?.reference || ""}`,
                ),
              ).catch(() => {
                Alert.alert(
                  locale === "en" ? "WhatsApp is not available." : "WhatsApp lama heli karo.",
                  locale === "en"
                    ? `Message us directly at ${WHATSAPP_NUMBER} on WhatsApp.`
                    : `Naga soo farriin tooska ah ${WHATSAPP_NUMBER} WhatsApp.`,
                );
              });
            }}
          >
            <MessageCircle size={16} color={COLORS.success} />
            <Text style={styles.whatsappText}>
              {locale === "en" ? "Chat on WhatsApp" : "WhatsApp la xiriir"}
            </Text>
          </GlassPressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  scroll: {
    width: "100%",
    maxWidth: 620,
    alignSelf: "center",
    padding: SPACING.xl,
    alignItems: "center",
    paddingBottom: SPACING.xxl,
  },
  photos: { flexDirection: "row", gap: 8, alignItems: "center", marginBottom: 9, flexWrap: "wrap" },
  successCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 1,
    borderColor: "#FFCF9C",
    backgroundColor: "#FFE6C6",
    alignItems: "center",
    justifyContent: "center",
    marginTop: SPACING.xl,
    marginBottom: SPACING.lg,
    overflow: "hidden",
  },
  successImage: { width: 82, height: 82 },
  title: {
    fontSize: 28,
    letterSpacing: -0.7,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    textAlign: "center",
    marginBottom: SPACING.sm,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    marginBottom: SPACING.xl,
    maxWidth: 320,
  },
  detailCard: {
    width: "100%",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.lg,
  },
  detailRow: {
    gap: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: SPACING.sm,
  },
  queuedCard: {
    width: "100%",
    backgroundColor: COLORS.warningBg,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.warning,
    marginBottom: SPACING.lg,
  },
  queuedTitle: { fontSize: 15, color: "#774009", fontFamily: FONTS.bold, marginBottom: SPACING.xs },
  queuedText: { fontSize: 13, color: COLORS.textSecondary, fontFamily: FONTS.regular, lineHeight: 19 },
  detailDivider: { height: 1, backgroundColor: COLORS.border },
  detailLabel: { flexShrink: 1, fontSize: 13, color: COLORS.textSecondary, fontFamily: FONTS.medium },
  detailValue: {
    flexShrink: 1,
    textAlign: "right",
    fontSize: 14,
    color: COLORS.black,
    fontFamily: FONTS.semibold,
  },
  total: { color: "#A03604", fontFamily: FONTS.bold, fontSize: 16 },
  nextCard: {
    width: "100%",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.lg,
  },
  nextTitle: {
    fontSize: 15,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.md,
  },
  nextStep: { flexDirection: "row", alignItems: "flex-start", gap: SPACING.md, marginBottom: SPACING.md },
  stepBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  stepTitle: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: 2 },
  stepDesc: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 17 },
  actions: { width: "100%", gap: SPACING.sm, marginTop: SPACING.md },
  primaryBtn: {
    minHeight: 52,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.xxl,
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
  },
  primaryText: {
    flexShrink: 1,
    textAlign: "center",
    color: COLORS.black,
    fontSize: 16,
    fontFamily: FONTS.bold,
  },
  secondaryBtn: {
    minHeight: 50,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.xxl,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    textAlign: "center",
    color: COLORS.primaryDark,
    fontSize: 15,
    fontFamily: FONTS.semibold,
  },
  whatsappBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.xs,
    minHeight: 44,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.xxl,
  },
  whatsappText: {
    flexShrink: 1,
    textAlign: "center",
    color: "#146444",
    fontSize: 14,
    fontFamily: FONTS.semibold,
  },
});
