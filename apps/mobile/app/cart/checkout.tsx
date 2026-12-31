import { GlassPressable } from "@/components/ui/Glass";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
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
  MessageCircle,
  Smartphone, Wallet, Phone, Landmark,
  ChevronDown,
  Check,
  Plane,
  Ship,
} from "lucide-react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS, whatsappOrderLink } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useCartStore, describeCartOptions } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { FadeIn } from "@/components/animations/FadeIn";
import EmptyCart from "@/components/cart/EmptyCart";
import StepIndicator from "@/components/checkout/StepIndicator";
import PaymentMethodCard from "@/components/checkout/PaymentMethodCard";
import { formatUSD, generateOrderRef, WHATSAPP_NUMBER } from "@/lib/utils";
import { createOrder, getSavedPaymentMethods, readAddresses, type SavedAddress, type SavedPaymentMethod } from "@/db";
import { validateCartRemote } from "@/lib/cartValidateRemote";
import { resolveMoq } from "@/lib/moqIngest";
import { isMarketProduct, marketCartIssue, marketQuantity } from "@/lib/listingCart";
import { useEnglishCartItems } from "@/lib/useEnglishListings";
import { SmartRoute } from "@/components/orders/SmartRoute";
import { useBasketFee } from "@/lib/useBasketFee";
import { priceBasket } from "@/lib/basketPricing";
import { releaseShipping, basketNotice } from "@/lib/basketReview";
import { getFxSync, refreshFx, useFx } from "@/lib/exchange";
import { readPaymentPref, readShippingPref, writePaymentPref, writeShippingPref } from "@/lib/prefs";

function validNumber(value: string) {
  return /^\+?[0-9\s-]+$/.test(value.trim()) && value.replace(/\D/g, "").length >= 7;
}

/**
 * Payment Methods saves the customer's preferred channel under its own ids;
 * this screen's cards predate that list. Without a mapping the preference was
 * silently ignored and the customer re-picked the same wallet every checkout.
 */
const PREF_TO_CHECKOUT_METHOD: Record<string, string> = {
  zaad: "zaad",
  edahab: "edahab",
  evc_plus: "evc",
  premier: "premier",
  sahal: "sahal",
  bank_transfer: "bank",
};

const CITIES = [
  "Mogadishu",
  "Hargeisa",
  "Berbera",
  "Kismayo",
  "Garowe",
  "Bosaso",
  "Mandera",
  "Nairobi",
];

export default function CheckoutScreen() {
  const owner = useAuthStore((s) => s.user?.id);
  return <CheckoutScreenContent key={owner ?? "guest"} />;
}

function CheckoutScreenContent() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const so = locale === "so";
  const STEP_LABELS = [t("checkout.contact"), t("checkout.shipping"), t("checkout.payment"), t("checkout.confirm")];
  const shippingQuoteText = (cost: number | null) => cost === null
    ? (so ? "Marka la miisaamo" : "Est. after weighing")
    : `${so ? "Qiyaas" : "Est."} ${formatUSD(cost)}`;
  const arrival = so ? "Bixi marka uu yimaado" : "Pay on arrival";
  const reviewTitle = so ? "Dib u eeg dambiisha" : "Cart needs review";
  const orderError = () => Alert.alert(
    so ? "Dalabka lama xaqiijin" : "Order unconfirmed",
    so ? "Hubi Dalabyadayda ka hor intaadan mar kale isku dayin." : "Check My Orders before trying again. Your cart has been kept."
  );
  const cartItems = useCartStore((s) => s.items);
  const namedItems = useEnglishCartItems(cartItems);
  // A supplier listing can be absent from the server catalogue. An unchecked
  // server response never overrides its captured minimum or pack multiple.
  const marketCheck = useMemo(() => {
    let hasMarketItems = false;
    for (const line of namedItems) {
      const { product } = line;
      if (!isMarketProduct(product)) continue;
      hasMarketItems = true;
      const issue = marketCartIssue(line, locale);
      if (issue) {
        const name = (so && product.title_somali) || product.title_english || product.title_original;
        return { hasMarketItems, issue: name + " · " + issue };
      }
    }
    return { hasMarketItems, issue: null };
  }, [namedItems, locale, so]);
  const { city: target, mode } = useLocalSearchParams<{city?: string; mode?: string}>();
  const initialCity = typeof target === "string" && CITIES.includes(target) ? target : "";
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
      router.replace({ pathname: "/(auth)/login", params: { resume: "checkout" } });
    }
  }, [authReady, user, router]);

  const [step, setStep] = useState(0);
  // Place Order in-flight state: a double-tap on the final button must never
  // submit the order twice (the customer would be charged twice).
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // A timeout can occur after the order commits. Retry the same unchanged
  // selection with its original reference, never a second order number.
  const attempt = useRef<{ key: string; reference: string } | null>(null);
  const [showCityDropdown, setShowCityDropdown] = useState(false);

  // Step 1 — Contact
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [city, setCity] = useState(initialCity);
  const [address, setAddress] = useState("");

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const touched = useRef(false);
  const applyAddress = React.useCallback((row: SavedAddress) => {
    const destination = CITIES.find((name) => name.toLowerCase() === row.city?.trim().toLowerCase());
    setCity(destination ?? "");
    setPhone(row.phone || user?.phone || "");
    setFullName(row.full_name || user?.full_name || "");
    setAddress([row.address_line1, row.address_line2, row.district].filter(Boolean).join(", "));
    setShowCityDropdown(false);
  }, [user?.full_name, user?.phone]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void readAddresses(user.id).then(({ addresses }) => {
      if (!active) return;
      const own = addresses.filter((row) => row.user_id === user.id);
      setSavedAddresses(own);
      const preferred = own.find((row) => row.is_default);
      if (preferred && !touched.current && (!initialCity || preferred.city?.trim().toLowerCase() === initialCity.toLowerCase())) applyAddress(preferred);
    }).catch(() => { /* Manual delivery details remain available offline. */ });
    return () => { active = false; };
  }, [user?.id, applyAddress, initialCity]);

  // Step 2 — Shipping
  const pickedShipping = useRef(mode === "air" || mode === "sea");
  const [shippingMethod, setShippingMethod] = useState<"air" | "sea">(mode === "sea" ? "sea" : "air");

  // Step 3 — Payment
  const [paymentMethod, setPaymentMethod] = useState("");
  const [paymentIdentifier, setPaymentIdentifier] = useState("");
  const [savedMethods, setSavedMethods] = useState<SavedPaymentMethod[]>([]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void getSavedPaymentMethods(user.id).then(rows => {
      if (active) setSavedMethods(rows);
    }).catch(() => { /* The customer can still enter a number manually. */ });
    return () => { active = false; };
  }, [user?.id]);
  const matchingMethods = savedMethods.filter(row => PREF_TO_CHECKOUT_METHOD[row.method] === paymentMethod);


  /* Seed both choices from what the customer already told us in Settings and
     Payment Methods. They were written by those screens but never read back,
     so every checkout started on air freight and an empty wallet — the two
     choices with money attached reset themselves each time. */
  useEffect(() => {
    let active = true;
    void (async () => {
      const [ship, pay] = await Promise.all([readShippingPref(), readPaymentPref()]);
      if (!active) return;
      if (ship && !pickedShipping.current) setShippingMethod(ship);
      const mapped = pay ? PREF_TO_CHECKOUT_METHOD[pay] : undefined;
      if (mapped) setPaymentMethod((cur) => cur || mapped);
    })();
    return () => {
      active = false;
    };
  }, []);

  const pickShipping = (method: "air" | "sea") => {
    pickedShipping.current = true;
    setShippingMethod(method);
    void writeShippingPref(method);
    Haptics.selectionAsync();
  };

  const pickPayment = (method: string) => {
    if (method === paymentMethod) return;
    setPaymentMethod(method);
    setPaymentIdentifier("");
    Haptics.selectionAsync();
    // Remember it under the id Payment Methods understands, so that screen and
    // this one agree on one preference instead of two.
    const prefId = Object.keys(PREF_TO_CHECKOUT_METHOD).find(
      (k) => PREF_TO_CHECKOUT_METHOD[k] === method
    );
    if (prefId) void writePaymentPref(prefId);
  };

  // Step 4 — Confirm
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [deliveryNotes, setDeliveryNotes] = useState("");

  // Cost calculation — auto-calculate shipping based on cart items
  // Note: Domestic shipping within China is included in product price
  // Customer pays international shipping (air/sea) when goods arrive in Somalia
  const { cnyPerUsd } = useFx();
  const {quote:feeQuote, failed:feeFailed, retry:retryFee} = useBasketFee(cartItems, cnyPerUsd);
  const basket = useMemo(() => priceBasket(cartItems, cnyPerUsd, feeQuote), [cartItems, cnyPerUsd, feeQuote]);
  const subtotal = basket.goods / 100;
  const serviceFee = basket.kind === "ready" ? basket.fee / 100 : 0;
  const shippingQuotes = useMemo(() => releaseShipping(cartItems), [cartItems]);
  // The method the customer actually picked — what the order summary quotes.
  const estimatedShipping = shippingQuotes[shippingMethod];

  const grandTotal = basket.kind === "ready" ? basket.total / 100 : 0; // shipping paid on arrival in Somalia

  useEffect(() => { setAcceptedTerms(false); }, [basket, shippingMethod, estimatedShipping, city, paymentMethod]);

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

  if (!cartItems.length && !submitting) {
    return <SafeAreaView style={styles.container}><ScreenHeader fallback="/cart">{t("checkout.title")}</ScreenHeader><EmptyCart /></SafeAreaView>;
  }

  if (basket.kind === "unquoted" && !marketCheck.issue && !submitting) {
    return <SafeAreaView style={styles.container}>
      <ScreenHeader fallback="/cart">{t("checkout.title")}</ScreenHeader>
      <View style={styles.reviewContent}>
        {feeFailed ? <>
          <Text style={styles.reviewText}>{so ? "Khidmadda lama helin. Dambiishaadu way kaydsan tahay." : "Couldn’t load the fee. Your basket is saved."}</Text>
          <GlassPressable tone="primary" style={styles.nextBtn} onPress={retryFee}><Text style={styles.nextBtnText}>
            {so ? "Isku day mar kale" : "Try again"}</Text></GlassPressable>
        </> : <ActivityIndicator color={COLORS.primary} size="large" />}
      </View>
    </SafeAreaView>;
  }

  if ((marketCheck.issue || basket.kind !== "ready") && !submitting) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenHeader fallback="/cart">{reviewTitle}</ScreenHeader>
        <ScrollView contentContainerStyle={styles.reviewContent}>
          <Text style={styles.reviewText}>{marketCheck.issue ?? basketNotice(basket, so)}</Text>
          <GlassPressable tone="primary" accessibilityRole="button" style={styles.nextBtn} onPress={() => router.replace("/cart")}>
            <Text style={styles.nextBtnText}>{so ? "Hubi dambiisha" : "Review basket"}</Text>
          </GlassPressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const canProceed = () => {
    switch (step) {
      case 0:
        return (
          fullName.trim().length >= 2 &&
          validNumber(phone) &&
          city.trim() &&
          address.trim()
        );
      case 1: return !!shippingMethod;
      case 2:
        if (!paymentMethod) return false;
        // require a phone / account for non-WhatsApp methods
        if (paymentMethod !== "whatsapp" && !validNumber(paymentIdentifier)) {
          return false;
        }
        return true;
      case 3: return acceptedTerms;
      default: return false;
    }
  };

  const handleNext = () => {
    if (!canProceed()) {
      Alert.alert(so ? "Xog baa maqan" : "Check your details", step === 3
        ? (so ? "Aqbal shuruudaha si aad u sii waddo." : "Accept the terms to place your order.")
        : (so ? "Buuxi xogta oo dhan. Geli ugu yaraan 7 lambar." : "Complete all fields. Phone and account numbers need at least 7 digits."));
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
    // An empty cart has nothing to sell: a $0 order would be a phantom row staff
    // cannot fulfil, and the remote MOQ gate deliberately passes 0 items.
    if (cartItems.length === 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert(
        locale === "en" ? "Your cart is empty" : "Gariinkaagu waa madhan yahay",
        locale === "en"
          ? "Add at least one product before placing an order."
          : "Ku dar ugu yaraan hal badeeco ka hor inta aanad dalab gudbin.",
        [{ text: locale === "en" ? "OK" : "Hagaag", onPress: () => router.replace("/cart") }]
      );
      return;
    }
    // Defence in depth for the login gate: money only moves for a signed-in
    // account (the session behind this UI, not a typed-in name/phone).
    if (!user) {
      Alert.alert(
        locale === "en" ? "Sign in required" : "Galin loo baahan yahay",
        locale === "en"
          ? "You must be signed in to place an order."
          : "Waa inaad gashaa akoonka si aad dalab u gudbiso.",
        [{ text: locale === "en" ? "Sign In" : "Gal", onPress: () => router.push({ pathname: "/(auth)/login", params: { resume: "1" } }) }]
      );
      return;
    }
    if (marketCheck.issue) {
      Alert.alert(reviewTitle, marketCheck.issue);
      return;
    }
    if (basket.kind !== "ready") return;
    // One resolution per line: it is the number the customer was shown, the
    // number the offline gate below tests, and the number the order keeps.
    const resolutions = cartItems.map((it) => isMarketProduct(it.product)
      ? { displayMoq: marketQuantity(it.product).minimum, enforce: true }
      : resolveMoq(it.product));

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
      Alert.alert(reviewTitle, validation.messages.join("\n"));
      return;
    }
    // ran === false means the function was skipped or unreachable — for a guest
    // it also means no JWT to send. A supplier minimum is a fact about the
    // listing, not about the network, so the local resolution holds here.
    if (!validation.ran) {
      const under = namedItems
        .map((it, i) => ({ it, moq: resolutions[i] }))
        .filter(({ it, moq }) => moq?.enforce && it.quantity < (moq?.displayMoq ?? 1));
      if (under.length > 0) {
        Alert.alert(
          reviewTitle,
          under
            .map(({ it, moq }) =>
              `${it.product.title_english || it.product.title_original}: minimum ${moq?.displayMoq} (you have ${it.quantity}).`
            )
            .join("\n")
        );
        return;
      }
    }
    // Production stores no recipient/phone/payment-method columns on `orders`;
    // checkout folds them into `notes` (→ orders.notes) so staff can still
    // arrange WhatsApp payment. The server recomputes the money — this screen's
    // totals are only a preview.
    const notes = [
      deliveryNotes.trim(),
      `Recipient: ${fullName.trim()} · Phone: ${phone.trim()}`,
      `Payment: ${paymentMethod.toUpperCase()}${paymentIdentifier.trim() ? ` (${paymentIdentifier.trim()})` : ""}`,
    ]
      .filter(Boolean)
      .join("\n");

    // refreshFx was already pulled in parallel with the cart validation above.
    const latest = getFxSync();
    const current = priceBasket(cartItems, latest.cnyPerUsd, feeQuote);
    if (useAuthStore.getState().user?.id !== user.id || useCartStore.getState().items !== cartItems ||
        current.kind !== "ready" || current.goods !== basket.goods || current.fee !== basket.fee ||
        current.unitUSD.some((price, index) => price !== basket.unitUSD[index])) {
      setAcceptedTerms(false);
      Alert.alert(reviewTitle, so ? "Hubi wadarta cusub." : "Your basket changed. Review the new total.");
      return;
    }
    const key = JSON.stringify([user.id, cartItems.map(x => [x.id, x.quantity, x.selected_options, x.price_cny_snapshot]),
      current.unitUSD, current.total, shippingMethod, city, address, notes]);
    if (attempt.current?.key !== key) {
      attempt.current = { key, reference: generateOrderRef() + "-" + Date.now().toString(36).toUpperCase() };
    }
    const result = await createOrder({
      reference: attempt.current.reference,
      pricing_version: 2,
      status: "pending",
      items: cartItems.map((it, i) => ({
        id: it.id,
        product_id: it.product_id ?? it.product?.id,
        product_name: namedItems[i].product.title_english || it.product.title_original,
        quantity: it.quantity,
        price_usd: current.unitUSD[i],
        line_total_usd: current.amounts[i] / 100,
        marketplace: it.product.marketplace,
        source_url: it.product.source_url,
        image_url: it.product.images?.[0],
        price_cny: it.price_cny_snapshot,
        exchange_rate: latest.cnyPerUsd,
        // What the customer was actually held to, not the raw column: a
        // supplier minimum the parser read off the page never reaches this
        // row unless the cart enforced it.
        moq: resolutions[i]?.displayMoq ?? it.product.moq,
        variant: describeCartOptions(it) || undefined,
      })),
      subtotal_usd: subtotal,
      service_fee_usd: serviceFee,
      total_usd: grandTotal,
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

    if (useAuthStore.getState().user?.id !== user.id) return;
    if (!result.ok || !result.id) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (result.error?.includes("minimum merchandise cart")) {
        Alert.alert(reviewTitle, so ? "Qiimaha alaabta dambiishu waa inuu ugu yaraan noqdaa $150. Rarista iyo khidmadaha kuma jiraan." : "Your cart must contain at least $150 in merchandise. Fees and freight do not count.");
      } else if (result.error?.includes("review before submitting")) {
        setAcceptedTerms(false);
        attempt.current = null;
        Alert.alert(reviewTitle, so ? "Hubi qiimaha iyo dalabyadaada ka hor intaadan mar kale isku dayin." : "Check your orders and review the latest prices before trying again.");
      } else if (result.error?.includes("submit_mobile_order_v2")) {
        Alert.alert(reviewTitle, so ? "Dalabka weli ma diri karno. Dambiishaada waa la hayaa. Codso qiime WhatsApp." : "Checkout is temporarily unavailable. Your basket is saved. You can request a quote on WhatsApp.");
      } else orderError();
      return;
    }
    if (result.stored) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (useCartStore.getState().items === cartItems) useCartStore.getState().clearCart();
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
      if (useAuthStore.getState().user?.id === user.id) orderError();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const renderStep1 = () => (
    <View style={styles.stepContent}>
      <Text accessibilityRole="header" style={styles.stepTitle}>{t("checkout.contactInfo")}</Text>
      {savedAddresses.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 10, paddingBottom: 15 }}>
          {savedAddresses.map((row, index) => (
            <GlassPressable tone="peach" key={row.id ?? index} accessibilityRole="button" style={styles.addressChoice}
              onPress={() => { touched.current = true; applyAddress(row); void Haptics.selectionAsync(); }}>
              <Text style={styles.addressLabel}>{row.label} · {row.city}</Text>
              <Text style={styles.addressSummary} numberOfLines={1}>{row.address_line1}</Text>
            </GlassPressable>
          ))}
        </ScrollView>
      )}
      <Text style={styles.label}>{t("checkout.fullName")}</Text>
      <TextInput style={styles.input} autoComplete="name" placeholder="Ahmed Hassan" placeholderTextColor={COLORS.gray400} accessibilityLabel={t("checkout.fullName")} value={fullName} onChangeText={(value) => { touched.current = true; setFullName(value); }} autoCapitalize="words" />
      <Text style={styles.label}>{t("checkout.phoneNumber")}</Text>
      <TextInput style={styles.input} placeholder="+252 61 234 5678" placeholderTextColor={COLORS.gray400} accessibilityLabel={t("checkout.phoneNumber")} autoComplete="tel" value={phone} onChangeText={(value) => { touched.current = true; setPhone(value); }} keyboardType="phone-pad" />
      <Text style={styles.label}>{t("checkout.city")}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showCityDropdown }} style={styles.dropdown} onPress={() => setShowCityDropdown(!showCityDropdown)} activeOpacity={0.7}>
        <Text style={[styles.dropdownText, !city && styles.placeholder]}>{city || t("checkout.selectCity")}</Text>
        <ChevronDown size={18} color={COLORS.gray400} style={showCityDropdown ? { transform: [{ rotate: "180deg" }] } : undefined} />
      </TouchableOpacity>
      {showCityDropdown && (
        <View style={styles.dropdownList}>
          {CITIES.map((c) => (
            <TouchableOpacity key={c} accessibilityRole="button" accessibilityState={{ selected: c === city }} style={[styles.dropdownItem, c === city && styles.dropdownItemActive]} onPress={() => { touched.current = true; setCity(c); setShowCityDropdown(false); Haptics.selectionAsync(); }} activeOpacity={0.7}>
              <Text style={[styles.dropdownItemText, c === city && styles.dropdownItemTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <Text style={styles.label}>{t("checkout.deliveryAddress")}</Text>
      <TextInput style={[styles.input, styles.textArea]} placeholder={so ? "Waddada, dhismaha, guriga…" : "Street, building, apartment…"} placeholderTextColor={COLORS.gray400} accessibilityLabel={t("checkout.deliveryAddress")} value={address} onChangeText={(value) => { touched.current = true; setAddress(value); }} multiline numberOfLines={3} textAlignVertical="top" />
    </View>
  );

  const renderStep2 = () => (
    <View style={styles.stepContent}>
      <Text accessibilityRole="header" style={styles.stepTitle}>{t("checkout.shippingMethod")}</Text>
      <TouchableOpacity style={[styles.shippingCard, shippingMethod === "air" && styles.shippingCardActive]} accessibilityRole="radio" accessibilityState={{ checked: shippingMethod === "air" }} onPress={() => pickShipping("air")} activeOpacity={0.7}>
        <View style={styles.shippingIconBox}>
          <Plane size={28} color={shippingMethod === "air" ? COLORS.primary : COLORS.gray400} />
        </View>
        <View style={styles.shippingInfo}>
          <Text style={[styles.shippingTitle, shippingMethod === "air" && styles.shippingTitleActive]}>{t("checkout.airFreight")}</Text>
          <Text style={styles.shippingDesc}>7-14 {so ? "maalmood laga bilaabo bakhaarka Shiinaha" : "days from China warehouse"}</Text>
          <Text style={styles.shippingCost}>{shippingQuoteText(shippingQuotes.air)} · {arrival}</Text>
        </View>
        <View style={[styles.radioOuter, shippingMethod === "air" && styles.radioOuterActive]}>
          {shippingMethod === "air" && <View style={styles.radioDot} />}
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.shippingCard, shippingMethod === "sea" && styles.shippingCardActive]} accessibilityRole="radio" accessibilityState={{ checked: shippingMethod === "sea" }} onPress={() => pickShipping("sea")} activeOpacity={0.7}>
        <View style={styles.shippingIconBox}>
          <Ship size={28} color={shippingMethod === "sea" ? COLORS.primary : COLORS.gray400} />
        </View>
        <View style={styles.shippingInfo}>
          <Text style={[styles.shippingTitle, shippingMethod === "sea" && styles.shippingTitleActive]}>{t("checkout.seaFreight")}</Text>
          <Text style={styles.shippingDesc}>25-35 {so ? "maalmood laga bilaabo bakhaarka Shiinaha" : "days from China warehouse"}</Text>
          <Text style={styles.shippingCost}>{shippingQuoteText(shippingQuotes.sea)} · {arrival}</Text>
        </View>
        <View style={[styles.radioOuter, shippingMethod === "sea" && styles.radioOuterActive]}>
          {shippingMethod === "sea" && <View style={styles.radioDot} />}
        </View>
      </TouchableOpacity>

      {/* Route preview — show once city + method selected */}
      {city && (
        <View style={styles.routePreview}>
          <Text style={styles.routePreviewTitle}>
            {locale === "en" ? "Your delivery route" : "Jidka gaarsiintaada"}
          </Text>
          <SmartRoute method={shippingMethod} city={city} status="pending" preview />
        </View>
      )}
    </View>
  );

  const renderStep3 = () => (
    <View style={styles.stepContent}>
      <Text accessibilityRole="header" style={styles.stepTitle}>{t("checkout.paymentMethod")}</Text>
      <PaymentMethodCard icon={Smartphone} name="ZAAD" description={so ? "Lacag ku dir taleefanka" : "Mobile money transfer"} selected={paymentMethod === "zaad"} onSelect={() => pickPayment("zaad")} />
      <PaymentMethodCard icon={Wallet} name="eDahab" description={so ? "Ku bixi taleefanka" : "Mobile wallet payment"} selected={paymentMethod === "edahab"} onSelect={() => pickPayment("edahab")} />
      <PaymentMethodCard icon={Phone} name="EVC Plus" description={so ? "Lacag ku dir taleefanka" : "Mobile money transfer"} selected={paymentMethod === "evc"} onSelect={() => pickPayment("evc")} />
      <PaymentMethodCard icon={Wallet} name="Premier Wallet" description={so ? "Ku bixi taleefanka" : "Mobile wallet payment"} selected={paymentMethod === "premier"} onSelect={() => pickPayment("premier")} />
      <PaymentMethodCard icon={Wallet} name="Sahal" description={so ? "Lacag ku dir taleefanka" : "Mobile money transfer"} selected={paymentMethod === "sahal"} onSelect={() => pickPayment("sahal")} />
      <PaymentMethodCard icon={Landmark} name={so ? "Xawaaladda bangiga" : "Bank Transfer"} description={so ? "Lacag ku shub bangiga" : "Direct bank deposit"} selected={paymentMethod === "bank"} onSelect={() => pickPayment("bank")} />
      <PaymentMethodCard icon={MessageCircle} name={t("checkout.payOnWhatsApp")} description={so ? "Nagula heshii habka lacag bixinta" : "Arrange payment via chat"} selected={paymentMethod === "whatsapp"} onSelect={() => pickPayment("whatsapp")} />

      {paymentMethod && paymentMethod !== "whatsapp" ? (
        <View style={styles.paymentIdWrap}>
          <Text style={styles.label}>
            {paymentMethod === "bank"
              ? (so ? "Lambarka koontada bangiga" : "Bank account number")
              : (so ? "Taleefanka lacag bixinta" : "Mobile money phone number")}
          </Text>
          {matchingMethods.length > 0 && (
            <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingBottom: 10 }}>
              {matchingMethods.map(row => (
                <GlassPressable tone="peach" key={row.id} accessibilityRole="button" accessibilityState={{ selected: paymentIdentifier === row.identifier }}
                  style={[styles.addressChoice, paymentIdentifier === row.identifier && {borderColor: COLORS.primary}]}
                  onPress={() => setPaymentIdentifier(row.identifier)}>
                  <Text style={styles.addressLabel}>{so ? "Isticmaal" : "Use saved"} · •••• {row.identifier.slice(-4)}</Text>
                </GlassPressable>
              ))}
            </ScrollView>
          )}
          <TextInput
            style={styles.input}
            placeholder={paymentMethod === "bank" ? "e.g. 1234 5678 9012" : "+252 61 234 5678"}
            placeholderTextColor={COLORS.gray400}
            keyboardType={paymentMethod === "bank" ? "number-pad" : "phone-pad"}
            value={paymentIdentifier}
            onChangeText={setPaymentIdentifier}
          />
          <Text style={styles.paymentHint}>
            {paymentMethod === "bank"
              ? (so ? "Tilmaamaha bangiga waxaan kuugu soo diraynaa iimayl." : "We will email transfer instructions to confirm.")
              : (so ? "Waxaan xaqiijinaynaa lacagta ka hor inta aan la rarin." : "We'll confirm the transfer before shipping.")}
          </Text>
        </View>
      ) : null}
    </View>
  );

  const renderStep4 = () => (
    <View style={styles.stepContent}>
      <Text accessibilityRole="header" style={styles.stepTitle}>{t("checkout.orderSummary")}</Text>
      <View style={styles.summaryCard}>
        {namedItems.map((item, index) => (
          <View key={item.id} style={styles.summaryRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.summaryItemName}>{item.quantity} × {(so && item.product.title_somali) || item.product.title_english || item.product.title_original}</Text>
              {!!describeCartOptions(item) && <Text style={styles.addressSummary}>{describeCartOptions(item)}</Text>}
            </View>
            <Text style={styles.summaryItemPrice}>{formatUSD(basket.amounts[index] / 100)}</Text>
          </View>
        ))}
        {cartItems.length === 0 && (
          <View style={styles.emptyCartNotice}>
            <Text style={styles.emptyCartTitle}>
              {locale === "en" ? "Your cart is empty" : "Gariinkaagu waa madhan yahay"}
            </Text>
            <Text style={styles.emptyCartBody}>
              {locale === "en"
                ? "Add a product first — there is nothing to order."
                : "Marka hore ku dar badeeco — ma jiraan wax la dalban karo."}
            </Text>
          </View>
        )}
        <View style={styles.divider} />
        {/* The server recomputes subtotal + fee authoritatively; everything here is a preview. */}
        <View style={styles.summaryRow}><Text style={styles.summaryLabel}>{t("checkout.subtotal")} ({so ? "qiyaas" : "estimate"})</Text><Text style={styles.summaryValue}>{formatUSD(subtotal)}</Text></View>
        <View style={styles.summaryRow}><Text style={styles.summaryLabel}>{t("checkout.serviceFee")}</Text><Text style={styles.summaryValue}>{formatUSD(serviceFee)}</Text></View>
        <View style={styles.divider} />
        <View style={styles.summaryRow}><Text style={styles.totalLabel}>{so ? "Ka hor rarista" : "Before freight"}</Text><Text style={styles.totalValue}>{formatUSD(grandTotal)}</Text></View>
        <View style={styles.shippingNote}><Text style={styles.shippingNoteText}>{t("checkout.shipping")} · {shippingMethod === "air" ? t("checkout.airFreight") : t("checkout.seaFreight")} · {shippingQuoteText(estimatedShipping)} · {arrival}</Text></View>
        {marketCheck.hasMarketItems && <Text style={styles.paymentHint}>
          {so ? "ChinaSuuq ayaa hubinaysa qiimaha iyo kaydka. Lacag lagama jarayo marka aad dalbato."
            : "Supplier prices and stock are pending confirmation. Placing the order takes no payment."}
        </Text>}
      </View>
      <View style={styles.infoSummary}>
        <Text style={styles.infoLabel}>{t("checkout.contact")} · {fullName}</Text>
        <Text style={styles.infoLabel}>{t("checkout.phoneNumber")} · {phone}</Text>
        <Text style={styles.infoLabel}>{t("checkout.city")} · {city}</Text>
        <Text style={styles.infoLabel}>{t("checkout.deliveryAddress")} · {address}</Text>
        <Text style={styles.infoLabel}>{t("checkout.shipping")} · {shippingMethod === "air" ? t("checkout.airFreight") : t("checkout.seaFreight")}</Text>
        <Text style={styles.infoLabel}>{t("checkout.payment")} · {paymentMethod.toUpperCase()}{paymentIdentifier ? ` (${paymentIdentifier})` : ""}</Text>
      </View>

      <Text style={styles.label}>{so ? "Faahfaahinta gaarsiinta (ikhtiyaari)" : "Delivery notes (optional)"}</Text>
      <TextInput
        style={[styles.input, styles.textArea]}
        placeholder={so ? "Tilmaamaha gaarsiinta…" : "Any instructions for the courier..."}
        placeholderTextColor={COLORS.gray400}
        value={deliveryNotes}
        onChangeText={setDeliveryNotes}
        multiline
        numberOfLines={3}
        textAlignVertical="top"
      />
      <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: acceptedTerms }} style={styles.termsRow} onPress={() => setAcceptedTerms(!acceptedTerms)} activeOpacity={0.7}>
        <View style={[styles.checkbox, acceptedTerms && styles.checkboxActive]}>
          {acceptedTerms && <Check size={14} color={COLORS.white} strokeWidth={3} />}
        </View>
        <Text style={styles.termsText}>{t("checkout.termsAccepted")}</Text>
      </TouchableOpacity>
      <View style={styles.legalLinks}>
        <Text style={styles.legalLink} accessibilityRole="link" onPress={() => router.push("/profile/terms")}>{so ? "Shuruudaha" : "Terms of service"}</Text>
        <Text style={styles.legalLink} accessibilityRole="link" onPress={() => router.push("/profile/privacy")}>{so ? "Asturnaanta" : "Privacy policy"}</Text>
      </View>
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
      <ScreenHeader disabled={submitting} fallback="/cart" onBack={step > 0 ? () => setStep(step - 1) : undefined}>{t("checkout.title")}</ScreenHeader>

      {/* Step Indicator */}
      <StepIndicator steps={STEP_LABELS} currentStep={step} />

      {/* Content */}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex1}>
        <ScrollView key={step} pointerEvents={submitting ? "none" : "auto"} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <FadeIn duration={200} fromY={7}>{renderCurrentStep()}</FadeIn>
          <View style={styles.bottomSpacer} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Buttons */}
      <View style={styles.bottomBar}>
        <View style={styles.bottomRow}>
          {step > 0 && (
            <GlassPressable disabled={submitting} accessibilityRole="button" style={styles.backBtn} onPress={() => { setStep(step - 1); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}>
              <Text style={styles.backBtnText}>{t("common.back")}</Text>
            </GlassPressable>
          )}
          <GlassPressable tone="primary"
            style={[styles.nextBtn, { flex: 1 }, (submitting || (step === 3 && cartItems.length === 0)) && styles.nextBtnDisabled]}
            accessibilityRole="button" accessibilityState={{ busy: submitting, disabled: submitting || (step === 3 && cartItems.length === 0) }}
          onPress={handleNext}
            disabled={submitting || (step === 3 && cartItems.length === 0)}
          >
            <Text style={styles.nextBtnText}>
              {step === 3
                ? submitting
                  ? locale === "en"
                    ? "Placing…"
                    : "La gudbinayo…"
                  : t("checkout.placeOrder")
                : t("checkout.continue")}
            </Text>
          </GlassPressable>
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
            <Text style={styles.whatsappLinkText}>{so ? "Caawimo? Nagala hadal WhatsApp" : "Need help? Chat on WhatsApp"}</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  addressChoice: { justifyContent: "center", borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.softOrange, borderRadius: 14, padding: 12, gap: 4, maxWidth: 220 },
  addressLabel: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  addressSummary: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.gray600 },
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  flex1: { flex: 1 },
  scrollContent: { width: "100%", maxWidth: 720, alignSelf: "center", padding: SPACING.lg },
  reviewContent: { width: "100%", maxWidth: 620, alignSelf: "center", flexGrow: 1, justifyContent: "center", padding: SPACING.xl, gap: SPACING.lg },
  reviewText: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 22, color: COLORS.textSecondary, textAlign: "center" },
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
  paymentHint: { fontSize: 13, lineHeight: 19, color: COLORS.textSecondary, marginTop: 4 },
  // Steps
  stepContent: {},
  stepTitle: { fontSize: 20, letterSpacing: -0.35, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: SPACING.lg },
  label: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginBottom: SPACING.xs, marginTop: SPACING.md },
  input: { width: "100%", height: 52, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.lg, fontSize: 15, marginBottom: SPACING.sm, color: COLORS.black, backgroundColor: COLORS.white },
  // Dropdown
  dropdown: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 52, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.lg, backgroundColor: COLORS.white },
  dropdownText: { fontSize: 15, color: COLORS.black },
  placeholder: { color: COLORS.gray400 },
  dropdownList: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.border, marginTop: SPACING.xs },
  dropdownItem: { minHeight: 44, justifyContent: "center", paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.gray100 },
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
  shippingTitleActive: { color: "#A03604" },
  shippingDesc: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  shippingCost: { fontSize: 14, fontFamily: FONTS.bold, color: "#A03604", marginTop: SPACING.xs },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: COLORS.gray300, alignItems: "center", justifyContent: "center" },
  radioOuterActive: { borderColor: COLORS.primary },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: COLORS.primary },
  // Summary
  summaryCard: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  summaryRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: SPACING.xs },
  summaryItemName: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, marginRight: SPACING.md },
  summaryItemPrice: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  summaryLabel: { flex: 1, marginRight: 8, fontSize: 14, color: COLORS.textSecondary },
  summaryValue: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.md },
  totalLabel: { flex: 1, marginRight: 8, fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },
  totalValue: { fontSize: 20, fontFamily: FONTS.bold, color: COLORS.black },
  shippingNote: { flexDirection: "row", padding: SPACING.md, marginTop: SPACING.md, borderRadius: RADIUS.md, backgroundColor: COLORS.warmWhite },
  shippingNoteText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  infoSummary: { backgroundColor: COLORS.white, borderRadius: RADIUS.lg, padding: SPACING.lg, marginTop: SPACING.md, borderWidth: 1, borderColor: COLORS.border },
  infoLabel: { fontSize: 13, color: COLORS.textSecondary, marginBottom: SPACING.xs },
  legalLinks: { flexDirection: "row", flexWrap: "wrap", gap: SPACING.lg, marginLeft: 32 },
  legalLink: { color: "#A03604", fontFamily: FONTS.semibold, paddingVertical: 12, textDecorationLine: "underline" },
  termsRow: { minHeight: 44, flexDirection: "row", alignItems: "center", marginTop: SPACING.lg, gap: SPACING.sm },
  checkbox: { width: 24, height: 24, borderRadius: RADIUS.sm, borderWidth: 2, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  checkboxActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  termsText: { fontSize: 13, color: COLORS.textSecondary, flex: 1 },
  // Bottom
  bottomBar: { padding: SPACING.lg, paddingBottom: SPACING.sm, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.border },
  bottomRow: { width: "100%", maxWidth: 688, alignSelf: "center", flexDirection: "row", gap: SPACING.sm },
  backBtn: { maxWidth: "42%", minHeight: 50, paddingVertical: 8, borderRadius: RADIUS.lg, borderWidth: 1.5, borderColor: COLORS.border, justifyContent: "center", alignItems: "center", paddingHorizontal: SPACING.xl },
  backBtnText: { textAlign: "center", fontSize: 16, fontFamily: FONTS.semibold, color: COLORS.black },
  nextBtn: { minHeight: 50, paddingVertical: 8, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: "center", alignItems: "center" },
  nextBtnDisabled: { opacity: 0.6 },
  emptyCartNotice: {
    backgroundColor: COLORS.warmWhite,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginVertical: SPACING.sm,
  },
  emptyCartTitle: { fontSize: 14, fontFamily: FONTS.bold, color: COLORS.black },
  emptyCartBody: { fontSize: 12, color: COLORS.gray500, marginTop: 4, lineHeight: 17 },
  nextBtnText: { textAlign: "center", fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },
  whatsappLink: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 2, gap: SPACING.xs },
  whatsappLinkText: { flexShrink: 1, textAlign: "center", fontSize: 13, color: "#146444", fontFamily: FONTS.semibold },
  bottomSpacer: { height: 20 },
});
