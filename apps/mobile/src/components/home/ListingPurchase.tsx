import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { Check, MessageCircle, Minus, Plus, ShoppingCart } from "lucide-react-native";
import { useRouter } from "expo-router";
import { GlassPressable } from "@/components/ui/Glass";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { useI18n } from "@/lib/i18n";
import { useFx } from "@/lib/exchange";
import { COLORS, FONTS } from "@/lib/theme";
import { WHATSAPP_LINK } from "@/lib/constants";
import { MIN_GOODS_CENTS, priceBasket } from "@/lib/basketPricing";
import { formatUSD } from "@/lib/utils";
import { stageListingForLogin } from "@/lib/pendingListing";
import type { Listing } from "@/lib/marketApi";
import { displayUnit, marketCartIssue, listingProduct, listingMessage, listingOptions, marketLineIssue, marketQuantity,
  marketSnapshot, marketUnitPrice, MAX_MARKET_QUANTITY } from "@/lib/listingCart";

type Props = {
  item: Listing;
  fetchedAt?: string | null;
  open?: () => void;
  check?: (item: Listing, signal: AbortSignal) => Promise<void>;
};

export function ResultsCart() {
  const lines = useCartStore(s => s.items);
  const { locale } = useI18n();
  const router = useRouter();
  const { cnyPerUsd } = useFx();
  if (!lines.length) return null;
  const basket = priceBasket(lines, cnyPerUsd);
  const valid = basket.kind !== "invalid" && !lines.some(line => marketCartIssue(line, locale));
  const so = locale === "so";
  return <View style={s.dock}>
    {valid && <View style={s.meter}>
      <Text style={s.label}>{so ? "Alaabta" : "Goods"} · {formatUSD(basket.goods / 100)}</Text>
      <Text style={s.progressLabel}>{basket.kind === "short"
          ? so ? `Ka dhiman ${formatUSD(basket.missing / 100)}` : `${formatUSD(basket.missing / 100)} to minimum`
          : so ? "Ugu yaraan waa la gaaray" : "Minimum reached"}</Text>
      <View style={s.track}>
        <View style={[s.fill, { width: `${Math.min(100, basket.goods / MIN_GOODS_CENTS * 100)}%` }]} />
      </View>
    </View>}
    <GlassPressable tone="primary" style={[s.button, s.viewCart]} onPress={() => router.push("/cart")}>
      <ShoppingCart size={18} color={COLORS.black} />
      <Text style={[s.action, s.cartAction]}>{locale === "so" ? "Eeg dambiisha" : "View cart"} · {lines.length}</Text>
    </GlassPressable>
  </View>;
}

// Compact cards add the displayed minimum. Details also let buyers specify
// another valid quantity. Only an explicit check can spend a detail request.
export function ListingPurchase({ item, fetchedAt, open, check }: Props) {
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const router = useRouter();
  const { cnyPerUsd } = useFx();
  const account = useAuthStore(s => s.user?.id);
  const product = useMemo(() => listingProduct(item, fetchedAt), [item, fetchedAt]);
  const { minimum, unit, step, first } = marketQuantity(product);
  const inCart = useCartStore(s => s.items.find(line => line.product.id === product.id && line.selected_options?.Unit === unit)?.quantity);
  const [amount, setAmount] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [checking, setChecking] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => { current.current?.abort(); current.current = null; }, []);
  const qty = inCart ?? (amount === null ? first : Number(amount));
  const price = marketUnitPrice(product, qty);
  const issue = marketLineIssue(product, qty, locale);
  const snapshot = !issue ? marketSnapshot(product, qty, cnyPerUsd) : null;
  const ready = qty === first ? !!snapshot : !!marketSnapshot(product, first, cnyPerUsd);
  const total = snapshot ? formatUSD(snapshot.price_usd_estimated * qty) : null;
  const hasLink = !!product.source_url;
  const canCheck = hasLink && (item.market === "1688" || item.market === "alibaba");
  const minLabel = minimum === null ? l("Minimum not listed", "Tirada ugu yar lama sheegin")
    : l("Min. ", "Ugu yaraan ") + minimum + " " + displayUnit(unit, minimum, locale === "so");
  const checkLabel = minimum === null ? l("Check minimum", "Hubi tirada") : l("Check price", "Hubi qiimaha");
  const update = (value: string) => { setAmount(value); setFeedback(""); };
  const select = () => {
    if (!snapshot || !total || current.current || useAuthStore.getState().user?.id !== account) return;
    const before = useCartStore.getState();
    if (before.items.some(line => line.product.id === product.id && line.selected_options?.Unit === unit)) {
      router.push("/cart");
      return;
    }
    if (!account) {
      if (stageListingForLogin(snapshot, qty)) router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
      else setFeedback(l("Please sign in to continue.", "Fadlan gal akoonkaaga."));
      return;
    }
    before.addItem(snapshot, qty, listingOptions(snapshot), { exchange_rate: cnyPerUsd });
    if (useCartStore.getState().items === before.items)
      setFeedback(l("Couldn’t add this quantity.", "Tiradan laguma dari karin dambiisha."));
    else setFeedback("");
  };
  async function inspect() {
    if (!check || current.current || !canCheck) return;
    const controller = new AbortController();
    current.current = controller;
    setChecking(true);
    setFeedback("");
    try {
      await check(item, controller.signal);
    } catch {
      if (!controller.signal.aborted) setFeedback(l("Supplier details unavailable. Try again or contact ChinaSuuq.",
        "Faahfaahinta alaab-qeybiyaha lama helin. Isku day mar kale ama la xiriir ChinaSuuq."));
    } finally {
      if (current.current === controller) { current.current = null; setChecking(false); }
    }
  }
  async function whatsapp() {
    try {
      const text = listingMessage(item, minimum === null ? null : qty, locale);
      await Linking.openURL(WHATSAPP_LINK + "?text=" + encodeURIComponent(text));
    } catch {
      Alert.alert(l("WhatsApp is unavailable", "WhatsApp lama heli karo"),
        l("You can still shop in ChinaSuuq.", "Weli waxaad ka iibsan kartaa ChinaSuuq."));
    }
  }
  const cta = inCart ? l("In cart", "Dambiisha") + " · " + inCart
    : ready ? l("Add to cart", "Ku dar dambiisha")
    : !hasLink || !canCheck ? l("View details", "Eeg faahfaahinta") : checkLabel;
  const chosenPrice = !open && price ? (item.currency === "CNY" ? "¥" : "$") + price.toLocaleString("en-US", {
    minimumFractionDigits: 2, maximumFractionDigits: 6,
  }) : "";
  const nextTier = !open && product.market_order?.tiers.find(t => t.minQty > qty && t.price < (price ?? 0));
  const invalidAmount = ready && !snapshot;
  return (
    <View style={open ? s.compact : s.panel}>
      <View style={s.row}>
        <Text style={s.minimum}>{minLabel}</Text>
        {!open && step > 1 && <Text style={s.hint}>{l("Step ", "Tallaabo ")}{step}</Text>}
      </View>
      {!open && ready && (
        <View style={s.row}>
          <Text style={s.label}>{l("Quantity", "Tirada")}</Text>
          {inCart ? <Text style={s.selectedQty}>{inCart} {displayUnit(unit, inCart, locale === "so")}</Text> : <View style={s.counter}>
            <GlassPressable accessibilityLabel={l("Decrease quantity", "Yaree tirada")} style={s.step}
              disabled={qty <= first} onPress={() => update(String(Math.max(first, (Math.ceil(qty / step) - 1) * step)))}>
              <Minus color={COLORS.primaryDark} size={18} />
            </GlassPressable>
            <TextInput style={s.input} keyboardType="number-pad" maxLength={6} selectTextOnFocus returnKeyType="done"
              accessibilityLabel={l("Order quantity", "Tirada dalabka")} value={amount ?? String(first)}
              onChangeText={v => { if (/^\d{0,6}$/.test(v)) update(v); }} />
            <GlassPressable accessibilityLabel={l("Increase quantity", "Kordhi tirada")} tone="peach" style={s.step}
              disabled={(Math.floor(qty / step) + 1) * step > MAX_MARKET_QUANTITY}
              onPress={() => update(String(Math.max(first, (Math.floor(qty / step) + 1) * step)))}>
              <Plus color={COLORS.primaryDark} size={18} />
            </GlassPressable>
          </View>}
        </View>
      )}
      {!open && nextTier && <Text style={s.hint}>
        {l("Next price break at ", "Qiimo dhimis marka la gaaro ")}{nextTier.minQty} {displayUnit(unit, nextTier.minQty, locale === "so")} · {item.currency === "CNY" ? "¥" : "$"}{nextTier.price}
      </Text>}
      {total && <View style={s.row}>
        <Text style={s.hint}>{open ? l("Est. for ", "Qiyaas ") + qty : l("Est. ", "Qiyaas ") + qty + " × " + chosenPrice}</Text>
        <Text style={s.total}>{total}</Text>
      </View>}
      {!open && !inCart && !ready && <Text style={s.hint}>
        {!hasLink ? l("The product link couldn’t be verified.", "Xiriirka alaabta lama xaqiijin.")
          : canCheck ? l("Check this listing for the supplier minimum and unit price.", "Hubi tirada ugu yar iyo qiimaha halkii xabbo.")
          : l("ChinaSuuq needs to confirm the missing product details.", "ChinaSuuq ayaa xaqiijinaysa faahfaahinta maqan.")}
      </Text>}
      {!open && invalidAmount && <Text style={s.error}>{issue || l("Price unavailable for this quantity.", "Qiimahan lama helin.")}</Text>}
      {!!feedback && <Text accessibilityLiveRegion="polite" style={s.error}>{feedback}</Text>}
      {(!!open || ready || !!inCart || (canCheck && !!check)) && (
        <GlassPressable tone={inCart ? "peach" : "primary"} style={[s.button, open && s.compactButton]} disabled={checking || (!inCart && invalidAmount)}
          accessibilityLabel={cta + " · " + item.title}
          onPress={inCart ? () => router.push("/cart") : ready ? select : open ?? inspect}>
          {checking ? <ActivityIndicator color={COLORS.black} /> : inCart
            ? <Check size={16} color={COLORS.primaryDark} /> : ready ? <ShoppingCart size={16} color={COLORS.black} /> : null}
          <Text style={[s.action, open && s.compactLabel, open && locale === "so" && s.somaliLabel]}>
            {checking ? l("Checking…", "Waa la hubinayaa…") : cta}
          </Text>
        </GlassPressable>
      )}
      {!open && <GlassPressable style={s.whatsapp} onPress={whatsapp} disabled={invalidAmount || checking}>
        <MessageCircle color="#126941" size={18} />
        <Text style={s.whatsappLabel}>{l("Buy on WhatsApp", "WhatsApp ka iibso")}</Text>
      </GlassPressable>}
    </View>
  );
}

const s = StyleSheet.create({
  compact: { gap: 5, flexGrow: 1 },
  panel: { backgroundColor: "#FFF9F3", borderColor: "#F0DED0", borderWidth: 1, padding: 14, gap: 12, borderRadius: 22 },
  meter: { flexBasis: 146, flexGrow: 1, gap: 4 },
  viewCart: { flexBasis: 146, flexGrow: 1, paddingHorizontal: 6, gap: 5 },
  cartAction: { fontSize: 13, letterSpacing: -0.2 },
  progressLabel: { fontSize: 12, color: "#83421A", fontFamily: FONTS.medium },
  track: { height: 5, borderRadius: 3, backgroundColor: "#F4E6D8", overflow: "hidden" },
  fill: { height: 5, borderRadius: 3, backgroundColor: COLORS.primary },
  dock: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, backgroundColor: "#FFFDFA",
    paddingHorizontal: 14, paddingVertical: 10, borderTopColor: "#F0DED0", borderTopWidth: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 6 },
  minimum: { fontSize: 12, lineHeight: 16, color: "#635348", fontFamily: FONTS.medium, flexShrink: 1 },
  hint: { fontSize: 12, color: "#735D50", fontFamily: FONTS.medium, flexShrink: 1 },
  total: { fontSize: 15, color: COLORS.black, fontFamily: FONTS.bold, letterSpacing: -0.3 },
  label: { fontSize: 14, color: COLORS.black, fontFamily: FONTS.semibold },
  selectedQty: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 16, paddingVertical: 12, minHeight: 44 },
  counter: { flexDirection: "row", alignItems: "center", gap: 4 },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  input: { padding: 0, width: 70, textAlign: "center", fontSize: 17, color: COLORS.black, fontFamily: FONTS.bold },
  button: { minHeight: 46, borderRadius: 23, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", padding: 9 },
  action: { textAlign: "center", fontSize: 15, fontFamily: FONTS.bold, flexShrink: 1, color: COLORS.black },
  compactButton: { marginTop: "auto", minHeight: 44, padding: 6, gap: 5, shadowOpacity: 0.09, elevation: 1 },
  compactLabel: { fontSize: 13, letterSpacing: -0.2, lineHeight: 16 },
  somaliLabel: { fontSize: 12, letterSpacing: -0.3 },
  whatsapp: { minHeight: 46, borderWidth: 1, borderColor: "#B6DCCA", backgroundColor: "#EFFBF4", borderRadius: 23,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 8 },
  whatsappLabel: { fontSize: 14, color: "#126941", fontFamily: FONTS.bold, flexShrink: 1, textAlign: "center" },
  error: { color: "#9B2A12", fontFamily: FONTS.medium, fontSize: 13, lineHeight: 18 },
});
