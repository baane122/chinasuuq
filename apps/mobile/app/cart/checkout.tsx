import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Linking,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from "react-native";
import {
  ArrowLeft,
  MessageCircle,
  ChevronDown,
  Check,
  Plane,
  Ship,
} from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS, whatsappOrderLink } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import StepIndicator from "@/components/checkout/StepIndicator";
import { BasketFigures, BasketReviewSheet } from "@/components/cart/BasketReview";
import { destination, DESTINATIONS, estimateFreight, priceBasket } from "@/lib/basketPricing";
import { PAYMENT_METHODS, paymentLabel, reviewBasket } from "@/lib/basketReview";
import { validateCartItem } from "@/lib/cartValidation";
import { formatUSD, generateOrderRef, WHATSAPP_NUMBER } from "@/lib/utils";
import { createReviewedOrder } from "@/db";
import { validateCartRemote } from "@/lib/cartValidateRemote";
import { moqOrderRules, resolveMoq } from "@/lib/moqIngest";
import { SmartRoute } from "@/components/orders/SmartRoute";
import { getFxSync, refreshFx, useFx } from "@/lib/exchange";

export default function CheckoutScreen() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const { city: initialCity, mode } = useLocalSearchParams<{city?: string; mode?: string}>();
  const cartItems = useCartStore((s) => s.items);
  const { cnyPerUsd } = useFx();
  const so = locale === "so";
  const l = (en: string, somali: string) => so ? somali : en;
  const stepLabels = so ? ["Xiriir", "Rarista", "Bixinta", "Hubi"] : ["Contact", "Shipping", "Payment", "Confirm"];
  const [sharing, setSharing] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const user = useAuthStore((s) => s.user);
  const authReady = useAuthStore((s) => s.initialized);

  // Entering checkout is a money moment: pull the live rate now
  // (non-blocking — the preview keeps the last good cached value).
  useEffect(() => {
    refreshFx().catch(() => {});
  }, []);

  // HARD gate — cart requires login (product decision 2026-10-03). A guest
  // cannot checkout at all: send them to the sign-in screen instead of the
  // old advisory banner.
  useEffect(() => {
    if (authReady && !user) {
      router.replace("/(auth)/login");
    }
  }, [authReady, user, router]);

  const [step, setStep] = useState(0);
  // Place Order in-flight state: a double-tap on the final button must never
  // submit the order twice (the customer would be charged twice).
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [showCityDropdown, setShowCityDropdown] = useState(false);

  // Step 1 — Contact
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState<string>(() => destination(initialCity) ?? "");
  const [address, setAddress] = useState("");

  // Step 2 — Shipping
  const [shippingMethod, setShippingMethod] = useState<"air" | "sea">(mode === "sea" ? "sea" : "air");

  // Step 3 — Payment
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentIdentifier, setPaymentIdentifier] = useState("");

  // Step 4 — Confirm
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [deliveryNotes, setDeliveryNotes] = useState("");

  const selected = PAYMENT_METHODS.find(option => option.id === paymentMethod);
  const review = useMemo(() => reviewBasket(cartItems, cnyPerUsd, destination(city) ?? "Hargeisa", shippingMethod, locale),
    [cartItems, cnyPerUsd, city, shippingMethod, locale]);
  const basket = review.basket;
  const needsCorrection = useMemo(() => cartItems.some(item => {
    const { rules } = moqOrderRules(item.product, item.product.moq_raw_text);
    return validateCartItem({ itemId: item.id, quantity: item.quantity, locale, rules }).status === "needs_review";
  }), [cartItems, locale]);
  const shippingQuoteText = (method: "air" | "sea") => {
    const cost = estimateFreight(cartItems, city, method);
    return cost === null ? l("Quote required", "Qiime dalbo") : l("Est. ", "Qiyaas ") + formatUSD(cost / 100);
  };
  const reviewKey = JSON.stringify([user?.id, basket, review.freight, city, shippingMethod, paymentMethod,
    cartItems.map(item => [item.id, item.quantity, item.selected_options])]);
  useEffect(() => setAcceptedTerms(false), [reviewKey]);
  useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [step]);
  const goBack = () => router.canGoBack() ? router.back() : router.replace("/(tabs)/basket");

  // Guest hard gate (see effect above): a confirmed guest is being redirected
  // to /login; while the session is still restoring nobody but a signed-in
  // user gets past this spinner.
  if (!user) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator size="small" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (basket.kind !== "ready" || needsCorrection) {
    const canAsk = !needsCorrection && !review.invalidQuantity && basket.kind !== "short";
    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text accessibilityRole="header" style={styles.stepTitle}>{l("Review your basket", "Hubi dalabkaaga")}</Text>
          {needsCorrection && <Text style={styles.paymentHint}>{l("Review the supplier quantities in your basket.", "Hubi tirada alaabta ee dalabkaaga.")}</Text>}
          <BasketFigures review={review} />
          {canAsk && (
            <TouchableOpacity style={styles.quoteButton} onPress={() => setSharing(true)} accessibilityRole="button">
              <Text style={styles.nextBtnText}>{l("Review WhatsApp quote", "Hubi codsiga WhatsApp")}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.backBtn} onPress={goBack} accessibilityRole="button">
            <Text style={styles.backBtnText}>{l("Back", "Dib")}</Text>
          </TouchableOpacity>
          {sharing && canAsk && <BasketReviewSheet review={review} onClose={() => setSharing(false)} />}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const canProceed = () => {
    switch (step) {
      case 0:
        return (
          fullName.trim().length >= 2 &&
          /^[0-9+\s-]{7,}$/.test(phone.trim()) &&
          city.trim() &&
          address.trim()
        );
      case 1: return !!shippingMethod;
      case 2:
        if (!selected) return false;
        if (!selected.supported || review.quote) return true;
        // require a phone / account for non-WhatsApp methods
        if (paymentMethod !== "whatsapp" && !/^[0-9+\s-]{7,}$/.test(paymentIdentifier.trim())) {
          return false;
        }
        return true;
      case 3: return acceptedTerms && !!selected?.supported && !!destination(city) && review.freight !== null;
      default: return false;
    }
  };

  const handleNext = () => {
    if (!canProceed()) {
      Alert.alert(l("Incomplete", "Xog ayaa maqan"), l("Please complete this step first.", "Fadlan buuxi xogta loo baahan yahay."));
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (step < 3) {
      setStep(step + 1);
    } else {
      handlePlaceOrder();
    }
  };

  const placeOrder = async () => {
    // Defence in depth for the login gate: money only moves for a signed-in
    // account (the session behind this UI, not a typed-in name/phone).
    if (!user) {
      Alert.alert(
        locale === "en" ? "Sign in required" : "Galin loo baahan yahay",
        locale === "en"
          ? "You must be signed in to place an order."
          : "Waa inaad gashaa akoonka si aad dalab u gudbiso.",
        [{ text: locale === "en" ? "Sign In" : "Gal", onPress: () => router.push("/(auth)/login") }]
      );
      return;
    }
    if (!canProceed() || step !== 3 || !selected?.supported || review.quote) return;
    // One resolution per line: it is the number the customer was shown, the
    // number the offline gate below tests, and the number the order keeps.
    const resolutions = cartItems.map((it) => resolveMoq(it.product));

    // Server-authoritative MOQ/stock gate (best-effort: offline never blocks)
    // and the live-rate pull are independent network calls: run them
    // together. Submitting is THE money moment: the server prices every CNY
    // line at its own live rate, but the cached rate on this device backs the
    // line prices and the stamp — pull it first and wait. A failure keeps the
    // last good value; it never blocks the order.
    const [validation] = await Promise.all([
      validateCartRemote(
        cartItems.map((it, i) => ({
          productId: it.product_id ?? it.product?.id ?? it.id,
          quantity: it.quantity,
          minOrderQty: resolutions[i]?.displayMoq ?? null,
        }))
      ),
      refreshFx().catch(() => {}),
    ]);
    if (validation.blocking) {
      Alert.alert(l("Cart needs review", "Hubi dalabkaaga"), validation.messages.join("\n"));
      return;
    }
    // ran === false means the function was skipped or unreachable — for a guest
    // it also means no JWT to send. A supplier minimum is a fact about the
    // listing, not about the network, so the local resolution holds here.
    if (!validation.ran) {
      const under = cartItems
        .map((it, i) => ({ it, moq: resolutions[i] }))
        .filter(({ it, moq }) => moq?.enforce && it.quantity < (moq?.displayMoq ?? 1));
      if (under.length > 0) {
        Alert.alert(
          l("Cart needs review", "Hubi dalabkaaga"),
          under
            .map(({ it, moq }) =>
              `${it.product.title_english || it.product.title_original}: minimum ${moq?.displayMoq} (you have ${it.quantity}).`
            )
            .join("\n")
        );
        return;
      }
    }
    // Recheck the actual reviewed snapshot after both asynchronous validations.
    const latestItems = useCartStore.getState().items;
    const currentRate = getFxSync().cnyPerUsd;
    const latest = priceBasket(latestItems, currentRate);
    if (latestItems !== cartItems || useAuthStore.getState().user?.id !== user.id ||
        latest.kind !== "ready" || latest.goods !== basket.goods || latest.fee !== basket.fee ||
        latest.units.some((price, i) => price !== basket.units[i])) {
      setAcceptedTerms(false);
      Alert.alert(l("Review current prices", "Hubi qiimaha cusub"), l("Your basket changed. Review the latest total.", "Dalabka ayaa is beddelay. Hubi wadarta cusub."));
      return;
    }
    // Production stores no recipient/phone/payment-method columns on `orders`;
    // checkout folds them into `notes` (→ orders.notes) so staff can still
    // arrange WhatsApp payment. The server recomputes the money — this screen's
    // totals are only a preview.
    const notes = [
      deliveryNotes.trim(),
      `Recipient: ${fullName.trim()} · Phone: ${phone.trim()}`,
      `Payment: ${selected.label}${paymentIdentifier.trim() ? ` (${paymentIdentifier.trim()})` : ""}`,
    ]
      .filter(Boolean)
      .join("\n");

    // refreshFx was already pulled in parallel with the cart validation above.
    const result = await createReviewedOrder({
      reference: generateOrderRef(),
      status: "pending",
      items: cartItems.map((it, i) => ({
        id: it.id,
        product_id: it.product_id ?? it.product?.id,
        product_name: it.product.title_english || it.product.title_original,
        quantity: it.quantity,
        price_usd: basket.units[i] / 100,
        marketplace: it.product.marketplace,
        source_url: it.product.source_url,
        image_url: it.product.images?.[0],
        price_cny: it.price_cny_snapshot,
        exchange_rate: currentRate,
        // What the customer was actually held to, not the raw column: a
        // supplier minimum the parser read off the page never reaches this
        // row unless the cart enforced it.
        moq: resolutions[i]?.displayMoq ?? it.product.moq,
        variant: review.lines[i].variant || it.variant?.name,
      })),
      subtotal_usd: basket.goods / 100,
      service_fee_usd: basket.fee / 100,
      total_usd: basket.total / 100,
      shipping_method: shippingMethod,
      payment_status: "pending",
      payment_method: paymentMethod,
      recipient_name: fullName,
      phone,
      city,
      address,
      notes,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, user.id);

    if (!result.ok || !result.id || !result.stored) {
      setAcceptedTerms(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(l("Order not confirmed", "Dalabka lama xaqiijin"),
        result.error === "BASKET_REVIEW"
          ? l("Check the latest prices and fees before trying again.", "Hubi qiimaha iyo khidmadda cusub.")
          : result.error === "SIGN_IN_REQUIRED"
            ? l("Please sign in again.", "Fadlan mar kale gal.")
            : l("Checkout is unavailable. Your basket is saved. Check your orders before retrying.",
              "Adeegga hadda ma shaqaynayo. Dalabkaagu waa kaydsan yahay. Hubi dalabyadaada ka hor intaadan mar kale isku dayin."));
      return;
    }
    if (useAuthStore.getState().user?.id !== user.id) return;
    if (useCartStore.getState().items === cartItems) useCartStore.getState().clearCart();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.replace(`/orders/success?id=${result.id}`);
  };

  /** Guarded entry point for Place Order. The ref makes the guard synchronous
   *  — two taps inside one frame cannot both pass it — and the try/finally
   *  releases it on every path (validation alert, failure, success). */
  const handlePlaceOrder = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await placeOrder();
    } catch {
      setAcceptedTerms(false);
      Alert.alert(l("Couldn’t confirm the order", "Dalabka lama xaqiijin"),
        l("Check My Orders before trying again.", "Hubi dalabyadaada ka hor intaadan mar kale isku dayin."));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const renderStep1 = () => (
    <View style={styles.stepContent}>
      <Text style={styles.stepTitle}>{l("Contact Information", "Xogta xiriirka")}</Text>
      <Text style={styles.label}>{l("Full Name", "Magaca oo buuxa")}</Text>
      <TextInput style={styles.input} placeholder={l("Your name", "Magacaaga")} placeholderTextColor={COLORS.gray400} value={fullName} onChangeText={setFullName} autoCapitalize="words" />
      <Text style={styles.label}>{l("Phone Number", "Lambarka taleefanka")}</Text>
      <TextInput style={styles.input} placeholder="+252 61 234 5678" placeholderTextColor={COLORS.gray400} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Text style={styles.label}>{l("City", "Magaalada")}</Text>
      <TouchableOpacity style={styles.dropdown} onPress={() => setShowCityDropdown(!showCityDropdown)} activeOpacity={0.7}>
        <Text style={[styles.dropdownText, !city && styles.placeholder]}>{city || l("Select city", "Dooro magaalada")}</Text>
        <ChevronDown size={18} color={COLORS.gray400} style={showCityDropdown ? { transform: [{ rotate: "180deg" }] } : undefined} />
      </TouchableOpacity>
      {showCityDropdown && (
        <View style={styles.dropdownList}>
          {DESTINATIONS.map((c) => (
            <TouchableOpacity key={c} style={[styles.dropdownItem, c === city && styles.dropdownItemActive]} onPress={() => { setCity(c); setShowCityDropdown(false); Haptics.selectionAsync(); }} activeOpacity={0.7}>
              <Text style={[styles.dropdownItemText, c === city && styles.dropdownItemTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Text style={styles.label}>{l("Delivery Address", "Cinwaanka gaarsiinta")}</Text>
      <TextInput style={[styles.input, styles.textArea]} placeholder={l("Street, building, apartment", "Jidka, dhismaha, guriga")} placeholderTextColor={COLORS.gray400} value={address} onChangeText={setAddress} multiline numberOfLines={3} textAlignVertical="top" />
    </View>
  );

  const renderStep2 = () => (
    <View style={styles.stepContent}>
      <Text style={styles.stepTitle}>{l("Shipping Method", "Habka rarista")}</Text>
      <TouchableOpacity style={[styles.shippingCard, shippingMethod === "air" && styles.shippingCardActive]} onPress={() => { setShippingMethod("air"); Haptics.selectionAsync(); }} activeOpacity={0.7}>
        <View style={styles.shippingIconBox}>
          <Plane size={28} color={shippingMethod === "air" ? COLORS.primary : COLORS.gray400} />
        </View>
        <View style={styles.shippingInfo}>
          <Text style={[styles.shippingTitle, shippingMethod === "air" && styles.shippingTitleActive]}>{l("Air Freight", "Rarista diyaaradda")}</Text>
          <Text style={styles.shippingDesc}>{l("7-14 days from China warehouse", "7–14 maalmood laga bilaabo bakhaarka Shiinaha")}</Text>
          <Text style={styles.shippingCost}>{shippingQuoteText("air")} · {l("Pay on arrival", "Bixi marka ay timaaddo")}</Text>
        </View>
        <View style={[styles.radioOuter, shippingMethod === "air" && styles.radioOuterActive]}>
          {shippingMethod === "air" && <View style={styles.radioDot} />}
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.shippingCard, shippingMethod === "sea" && styles.shippingCardActive]} onPress={() => { setShippingMethod("sea"); Haptics.selectionAsync(); }} activeOpacity={0.7}>
        <View style={styles.shippingIconBox}>
          <Ship size={28} color={shippingMethod === "sea" ? COLORS.primary : COLORS.gray400} />
        </View>
        <View style={styles.shippingInfo}>
          <Text style={[styles.shippingTitle, shippingMethod === "sea" && styles.shippingTitleActive]}>{l("Sea Freight", "Rarista badda")}</Text>
          <Text style={styles.shippingDesc}>{l("25-35 days from China warehouse", "25–35 maalmood laga bilaabo bakhaarka Shiinaha")}</Text>
          <Text style={styles.shippingCost}>{shippingQuoteText("sea")} · {l("Pay on arrival", "Bixi marka ay timaaddo")}</Text>
        </View>
        <View style={[styles.radioOuter, shippingMethod === "sea" && styles.radioOuterActive]}>
          {shippingMethod === "sea" && <View style={styles.radioDot} />}
        </View>
      </TouchableOpacity>

      <BasketFigures review={review} />
      {/* Route preview — show once city + method selected */}
      {city && (
        <View style={styles.routePreview}>
          <Text style={styles.routePreviewTitle}>
            {locale === "en" ? "Your delivery route" : "Jidka gaarsiintaada"}
          </Text>
          <SmartRoute method={shippingMethod} city={city} status="pending" />
        </View>
      )}
    </View>
  );

  const renderStep3 = () => (
    <View style={styles.stepContent}>
      <Text style={styles.stepTitle}>{l("Payment preference", "Habka lacag bixinta")}</Text>
      <Text style={styles.explain}>{l("Choose how you prefer to pay. Staff confirm payment separately. Nothing is charged here.",
        "Dooro habka aad doorbidayso. Shaqaalaha ayaa xaqiijinaya bixinta. Halkan lacag lagama jarayo.")}</Text>
      {PAYMENT_METHODS.map(option => {
        const active = selected?.id === option.id;
        return (
          <TouchableOpacity key={option.id} accessibilityRole="radio" accessibilityState={{ checked: active }}
            style={[styles.paymentOption, active && styles.shippingCardActive]} activeOpacity={0.8}
            onPress={() => { setPaymentMethod(option.id); setPaymentIdentifier(""); Haptics.selectionAsync(); }}>
            <View style={[styles.walletMark, { backgroundColor: option.color }]}>
              <Text style={styles.walletLetter}>{option.mark}</Text>
            </View>
            <View style={styles.shippingInfo}>
              <Text style={styles.shippingTitle}>{paymentLabel(option.id, so)}</Text>
              <Text style={styles.shippingDesc}>{option.supported
                ? l("Staff confirmation", "Shaqaalaha ayaa xaqiijinaya")
                : l("Request via WhatsApp", "Ku codso WhatsApp")}</Text>
            </View>
            <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
              {active && <View style={styles.radioDot} />}
            </View>
          </TouchableOpacity>
        );
      })}
      {selected && !selected.supported && (
        <Text accessibilityRole="alert" style={styles.explain}>
          {l("Request this method by WhatsApp. Wait for staff to confirm availability.", "Habkan ku codso WhatsApp. Sug xaqiijinta shaqaalaha.")}
        </Text>
      )}
      {selected?.supported && !review.quote && paymentMethod !== "whatsapp" && (
        <View style={styles.paymentIdWrap}>
          <Text style={styles.label}>{l("Phone for payment instructions", "Taleefanka lacag bixinta")}</Text>
          <TextInput style={styles.input} keyboardType="phone-pad" maxLength={20}
            placeholder="+252 61 234 5678" placeholderTextColor={COLORS.textMuted}
            accessibilityLabel={l("Payment phone", "Taleefanka lacag bixinta")}
            value={paymentIdentifier} onChangeText={setPaymentIdentifier} />
          <Text style={styles.paymentHint}>{l("Never enter a PIN, card number or verification code.", "Ha gelin PIN, lambar kaar ama koodh xaqiijin.")}</Text>
        </View>
      )}
    </View>
  );

  const manual = review.quote || !selected?.supported;
  const renderStep4 = () => (
    <View style={styles.stepContent}>
      <Text style={styles.stepTitle}>{l("Review order", "Hubi dalabka")}</Text>
      <View style={styles.summaryCard}>
        {review.lines.map(line => (
          <View key={line.id} style={styles.summaryRow}>
            <Text style={styles.summaryItemName}>{line.title} × {line.quantity}{line.variant ? " · " + line.variant : ""}</Text>
            <Text style={styles.summaryItemPrice}>{line.amount}</Text>
          </View>
        ))}
      </View>
      <BasketFigures review={review} />
      <View style={styles.infoSummary}>
        <Text style={styles.infoLabel}>{review.city} · {review.method}</Text>
        <Text style={styles.shippingTitle}>{l("Payment preference", "Habka lacag bixinta")} · {paymentLabel(paymentMethod, so)}</Text>
        {!manual && <>
          <Text style={styles.infoLabel}>{fullName.trim()} · {phone.trim()}</Text>
          <Text style={styles.infoLabel}>{address.trim()}</Text>
          {!!paymentIdentifier && <Text style={styles.infoLabel}>{l("Payment phone", "Taleefanka lacag bixinta")} · {paymentIdentifier}</Text>}
        </>}
      </View>
      {manual ? (
        <Text style={styles.explain}>{l(
          "Send an unpaid request for staff confirmation. Your contact details and street address stay out of the PDF and WhatsApp draft.",
          "Dir codsi aan lacag laga bixin si shaqaaluhu u xaqiijiyaan. Xogta xiriirka iyo cinwaanka laguma darayo PDF-ka ama WhatsApp."
        )}</Text>
      ) : (
        <>
          <Text style={styles.explain}>{l(
            "Pending order for goods and service fee", "Dalabka alaabta iyo khidmadda ee sugaya xaqiijinta"
          )} · {formatUSD(basket.total / 100)}. {l("Freight is settled separately. No charge now.", "Rarista gooni ayaa loo bixiyaa. Lacag lagama jarayo hadda.")}</Text>
          <Text style={styles.label}>{l("Delivery notes (optional)", "Faahfaahinta gaarsiinta (ikhtiyaar)")}</Text>
          <TextInput style={[styles.input, styles.textArea]} maxLength={500}
            placeholder={l("Instructions for the courier", "Tilmaamaha qofka alaabta keenaya")}
            placeholderTextColor={COLORS.textMuted} value={deliveryNotes} onChangeText={setDeliveryNotes}
            multiline numberOfLines={3} textAlignVertical="top" />
          <TouchableOpacity style={styles.termsRow} accessibilityRole="checkbox" accessibilityState={{checked: acceptedTerms}}
            disabled={submitting} onPress={() => setAcceptedTerms(!acceptedTerms)} activeOpacity={0.7}>
            <View style={[styles.checkbox, acceptedTerms && styles.checkboxActive]}>
              {acceptedTerms && <Check size={14} color={COLORS.black} strokeWidth={3} />}
            </View>
            <Text style={styles.termsText}>{l("I agree to the Terms of Service and Privacy Policy.", "Waxaan oggolahay shuruudaha adeegga iyo siyaasadda asturnaanta.")}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.whatsappLink} onPress={() => setSharing(true)} disabled={submitting}>
            <MessageCircle size={16} color={COLORS.whatsapp} />
            <Text style={styles.whatsappLinkText}>{l("Review a WhatsApp request", "Hubi codsiga WhatsApp")}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );

  const renderCurrentStep = () => {
    switch (step) {
      case 0: return renderStep1();
      case 1: return renderStep2();
      case 2: return renderStep3();
      case 3: return renderStep4();
      default: return null;
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={goBack} disabled={submitting} activeOpacity={0.7}>
          <ArrowLeft size={22} color={COLORS.black} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t("checkout.title")}</Text>
      </View>

      {/* Step Indicator */}
      <StepIndicator steps={stepLabels} currentStep={step} />

      {/* Content */}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex1}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {renderCurrentStep()}
          <View style={styles.bottomSpacer} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Buttons */}
      <View style={styles.bottomBar}>
        <View style={styles.bottomRow}>
          {step > 0 && (
            <TouchableOpacity style={styles.backBtn} disabled={submitting} onPress={() => { setStep(step - 1); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }} activeOpacity={0.7}>
              <Text style={styles.backBtnText}>{l("Back", "Dib")}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.nextBtn, step === 0 && { flex: 1 }, submitting && styles.nextBtnDisabled]}
            onPress={step === 3 && manual ? () => setSharing(true) : handleNext}
            activeOpacity={0.8}
            disabled={submitting}
          >
            <Text style={styles.nextBtnText}>
              {step === 3 && manual ? l("Review request", "Hubi codsiga") : step === 3
                ? submitting
                  ? locale === "en"
                    ? "Placing…"
                    : "La gudbinayo…"
                  : t("checkout.placeOrder")
                : t("checkout.continue")}
            </Text>
          </TouchableOpacity>
        </View>
        {step < 3 && (
          <TouchableOpacity style={styles.whatsappLink} onPress={async () => {
            try {
              await Linking.openURL(whatsappOrderLink());
            } catch {
              // No WhatsApp on this device: hand the customer the number
              // instead of ignoring the failure.
              Alert.alert(
                locale === "en" ? "WhatsApp is not available." : "WhatsApp lama heli karo.",
                locale === "en"
                  ? `Message us directly at ${WHATSAPP_NUMBER} on WhatsApp.`
                  : `Naga soo farriin tooska ah ${WHATSAPP_NUMBER} WhatsApp.`
              );
            }
          }}>
            <MessageCircle size={16} color={COLORS.whatsapp} />
            <Text style={styles.whatsappLinkText}>{l("Need help? Chat on WhatsApp", "Caawimo ka hel WhatsApp")}</Text>
          </TouchableOpacity>
        )}
      </View>
      {sharing && <BasketReviewSheet review={review} paymentMethod={paymentMethod} onClose={() => setSharing(false)} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  flex1: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, backgroundColor: COLORS.white, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerBtn: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  headerTitle: { flex: 1, fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center", marginRight: 44 },
  scrollContent: { padding: SPACING.lg, width: "100%", maxWidth: 680, alignSelf: "center" },
  quoteButton: { minHeight: 50, borderRadius: 16, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center", padding: 12, marginBottom: 12 },
  paymentOption: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 18, padding: 12, marginBottom: 8, backgroundColor: COLORS.white },
  walletMark: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  walletLetter: { color: COLORS.white, fontFamily: FONTS.bold, fontSize: 22 },
  explain: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.textSecondary, marginVertical: 12 },
  // Route preview
  routePreview: {
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginTop: SPACING.sm,
  },
  routePreviewTitle: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    color: COLORS.black,
    marginBottom: SPACING.xs,
  },
  paymentIdWrap: { marginTop: SPACING.md },
  paymentHint: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
  // Steps
  stepContent: {},
  stepTitle: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: SPACING.lg },
  label: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginBottom: SPACING.xs, marginTop: SPACING.md },
  input: { width: "100%", height: 52, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.lg, fontSize: 15, marginBottom: SPACING.sm, color: COLORS.black, backgroundColor: COLORS.white },
  // Dropdown
  dropdown: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 52, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.lg, backgroundColor: COLORS.white },
  dropdownText: { fontSize: 15, color: COLORS.black },
  placeholder: { color: COLORS.gray400 },
  dropdownList: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, marginTop: SPACING.xs },
  dropdownItem: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.gray100 },
  dropdownItemActive: { backgroundColor: COLORS.softOrange },
  dropdownItemText: { fontSize: 15, color: COLORS.black },
  dropdownItemTextActive: { color: COLORS.primary, fontFamily: FONTS.semibold },
  textArea: { height: 100 },
  // Shipping
  shippingCard: { flexDirection: "row", alignItems: "center", backgroundColor: COLORS.white, borderRadius: RADIUS.lg, borderWidth: 1.5, borderColor: COLORS.border, padding: SPACING.lg, marginBottom: SPACING.md },
  shippingCardActive: { borderColor: COLORS.primary, backgroundColor: COLORS.softOrange },
  shippingIconBox: { width: 52, height: 52, borderRadius: RADIUS.md, backgroundColor: COLORS.gray50, alignItems: "center", justifyContent: "center", marginRight: SPACING.md },
  shippingInfo: { flex: 1 },
  shippingTitle: { fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
  shippingTitleActive: { color: COLORS.primary },
  shippingDesc: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  shippingCost: { fontSize: 14, fontFamily: FONTS.bold, color: COLORS.primary, marginTop: SPACING.xs },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: COLORS.gray300, alignItems: "center", justifyContent: "center" },
  radioOuterActive: { borderColor: COLORS.primary },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.primary },
  // Summary
  summaryCard: { marginBottom: 12, backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: SPACING.xs },
  summaryItemName: { fontSize: 14, color: COLORS.black, flex: 1, marginRight: SPACING.md },
  summaryItemPrice: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  summaryLabel: { fontSize: 14, color: COLORS.textSecondary },
  summaryValue: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.md },
  totalLabel: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },
  totalValue: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.primary },
  shippingNote: { flexDirection: "row", justifyContent: "flex-end", paddingTop: SPACING.xs },
  shippingNoteText: { fontSize: 12, fontFamily: FONTS.regular, color: COLORS.textMuted, fontStyle: "italic" },
  infoSummary: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg, marginTop: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  infoLabel: { fontSize: 13, color: COLORS.textSecondary, marginBottom: SPACING.xs },
  termsRow: { flexDirection: "row", alignItems: "center", marginTop: SPACING.lg, gap: SPACING.sm },
  checkbox: { width: 24, height: 24, borderRadius: RADIUS.sm, borderWidth: 2, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  checkboxActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  termsText: { fontSize: 13, color: COLORS.textSecondary, flex: 1 },
  // Bottom
  bottomBar: { padding: SPACING.lg, paddingBottom: SPACING.xxl, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border },
  bottomRow: { flexDirection: "row", gap: SPACING.sm },
  backBtn: { height: 50, borderRadius: RADIUS.lg, borderWidth: 1.5, borderColor: COLORS.border, justifyContent: "center", alignItems: "center", paddingHorizontal: SPACING.xl },
  backBtnText: { fontSize: 16, fontFamily: FONTS.semibold, color: COLORS.black },
  nextBtn: { minHeight: 50, padding: 10, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center", flex: 1 },
  nextBtnDisabled: { opacity: 0.6 },
  nextBtnText: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center" },
  whatsappLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: SPACING.md, gap: SPACING.xs },
  whatsappLinkText: { fontSize: 13, color: COLORS.whatsapp, fontFamily: FONTS.semibold },
  bottomSpacer: { height: 20 },
});
