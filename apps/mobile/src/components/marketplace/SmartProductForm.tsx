import { useWhatsAppTemplates } from "@/api/useWhatsAppTemplates";
// SmartProductForm — capture + MOQ-aware review flow for ChinaSuuq
// The captured page text is resolved by moqOrderRules() (@/lib/moqIngest) into a
// minimum + price ladder + carton size, shown with its provenance in
// MoqEvidenceCard, and validated by the MOQ engine (@/lib/moq).

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Linking,
} from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { useI18n } from "@/lib/i18n";
import { useRouter } from "expo-router";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { BottomSheet } from "@/components/BottomSheet";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import type { Marketplace, Product } from "@/types";
import { useFx, cnyToUsdSync } from "@/lib/exchange";
import { saveSourcingCapture, saveMoqDecision, enrichMoqWithAi } from "@/db";
import { moqOrderRules, describeMoq } from "@/lib/moqIngest";
import {
  type OrderRules,
  validateMOQ,
  calculateTierPrice,
  getSuggestedQuantities,
} from "@/lib/moq";
import MoqEvidenceCard from "./MoqEvidenceCard";
import ProductReviewSheet from "./ProductReviewSheet";

export interface CapturedListing {
  title: string;
  price: number; // CNY
  image: string;
  url: string;
  brand: string;
  platform: string; // marketplace id
  sourceId: string;
  /** MOQ-related lines scraped from the page (PRODUCT_CAPTURE_SCRIPT). */
  moqText?: string;
  /** AI Vision results — optional; set by the AI Scan flow. */
  aiVariants?: { label: string; options: string[] }[];
  aiCategory?: string | null;
}

interface SmartProductFormProps {
  visible: boolean;
  listing: CapturedListing | null;
  onClose: () => void;
}

// Common specs a customer may pick per category — freeform so any market item works
const COMMON_SPECS = ["Color", "Size", "Model", "Material", "Length", "Weight"];

/** Yuan → the USD text the price box shows; "" when there is no price yet. */
function usdTextFromCny(cny: number): string {
  const usd = cny > 0 ? cnyToUsdSync(cny) : 0;
  return usd > 0 ? usd.toFixed(2) : "";
}

export default function SmartProductForm({ visible, listing, onClose }: SmartProductFormProps) {
  const addItem = useCartStore((s) => s.addItem);
  const authUser = useAuthStore((s) => s.user);
  const router = useRouter();
  const { locale } = useI18n();
  const { productLink } = useWhatsAppTemplates(locale);
  const so = locale === "so";
  const [name, setName] = useState("");
  const [edited, setEdited] = useState(false);
  const submitted = useRef(false);

  const [qty, setQty] = useState(1);
  const [specs, setSpecs] = useState<Record<string, string>>({});
  const [activeSpec, setActiveSpec] = useState("Color");
  const [priceCny, setPriceCny] = useState(0);
  /** The price box: one state, the USD price exactly as typed/derived. */
  const [usdInput, setUsdInput] = useState("");
  const { cnyPerUsd: rate } = useFx();
  /** The USD number every other part of this sheet reads. */
  const usd = Number(usdInput) || 0;
  const [estKg, setEstKg] = useState("");
  const [estCbm, setEstCbm] = useState("");
  const [showReviewSheet, setShowReviewSheet] = useState(false);
  /** A minimum the reviewer accepted or typed — beats any machine reading. */
  const [manualMoq, setManualMoq] = useState<{ moq: number; raw: string | null } | null>(null);

  /** MOQ evidence scraped from the listing page. */
  const moqText = listing?.moqText ?? null;

  // Build a stable Product object from the listing (memoized for the review sheet)
  const product = useMemo<Product | null>(() => {
    if (!listing) return null;
    return {
      id: "web-" + listing.platform + "-" + (listing.sourceId || listing.url),
      marketplace: (listing.platform as Marketplace) || "1688",
      source_product_id: listing.sourceId || listing.url,
      source_url: listing.url,
      title_original: name.trim() || listing.title,
      title_english: name.trim() || listing.title,
      title_somali: name.trim() || listing.title,
      images: listing.image ? [listing.image] : [],
      category: "",
      attributes: specs,
      variants: [],
      // A fresh capture has NO evidence: moq 1 is the column default, i.e. "not
      // stated", so resolveMoq() reads the page text instead of trusting a 1.
      moq: manualMoq?.moq ?? 1,
      moq_source: manualMoq ? "manual" : null,
      moq_confidence: manualMoq ? 1 : null,
      moq_raw_text: manualMoq?.raw ?? (moqText || null),
      price_cny_min: priceCny,
      price_cny_max: priceCny,
      price_usd_estimated: usd,
      domestic_shipping_cny: 0,
      stock_status: "in_stock",
      supplier_rating: 0,
      sales_count: 0,
      last_synced_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
  }, [listing, specs, priceCny, usd, manualMoq, name, moqText]);

  // MOQ rules resolved from the captured page text (floor, ladder, carton, 混批)
  const order = useMemo(
    () => (product ? moqOrderRules(product, moqText) : null),
    [product, moqText]
  );
  const moqRules = useMemo<OrderRules>(
    () => order?.rules ?? { productMoq: 1, tiers: [] },
    [order]
  );
  const resolution = order?.resolution ?? null;

  // MOQ validation
  const validation = useMemo(() => validateMOQ(moqRules, qty), [moqRules, qty]);

  // Current tier
  const tier = useMemo(() => calculateTierPrice(moqRules, qty), [moqRules, qty]);

  const unit = !edited && tier?.priceCny ? tier.priceCny : priceCny;
  const ready = Number.isFinite(unit) && unit > 0 && Number.isSafeInteger(qty) && validation.valid;
  // Suggested quick-buy quantities
  const suggested = useMemo(() => getSuggestedQuantities(moqRules), [moqRules]);

  // Seed from the capture whenever the CAPTURE changes — identified by its page
  // signature, not by object identity. A parent that rebuilds the listing on
  // every render (and this screen re-renders on progress, price sweeps and FX)
  // would otherwise wipe qty/specs/weight/volume/price mid-typing, which is the
  // single most maddening thing a form can do to a customer.
  const seedKey = listing ? `${listing.sourceId}\u0000${listing.url}\u0000${listing.title}` : "";
  useEffect(() => {
    if (!listing) return;
    setShowReviewSheet(false);
    setName("");
    setEdited(false);
    setQty(1);
    setSpecs({});
    setEstKg("");
    setEstCbm("");
    setManualMoq(null);
    // The capture is a yuan figure: it is what gets stored, the box only mirrors it.
    const p = Number(listing.price) || 0;
    setPriceCny(p);
    setUsdInput(usdTextFromCny(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedKey]);

  useEffect(() => { if (visible) submitted.current = false; }, [visible]);

  // Keep a manually entered USD amount fixed when the live rate arrives.
  useEffect(() => {
    if (edited) setPriceCny(usd * rate || 0);
    else setUsdInput(usdTextFromCny(priceCny));
  }, [rate, priceCny, usd, edited]);

  // Land the customer on the real floor, not on a quantity they cannot buy.
  useEffect(() => {
    setQty((q) => (q < moqRules.productMoq ? moqRules.productMoq : q));
  }, [moqRules.productMoq, seedKey]);

  if (!listing) return null;

  /** Accept/override: remember it as manual, and hand it to the data layer. */
  const handleMoqDecision = (moq: number, rawText: string | null) => {
    setManualMoq({ moq, raw: rawText });
    if (product) void saveMoqDecision(product.id, { moq, source: "manual", confidence: 1, rawText });
  };

  const handleAdd = (quantity: number, choices: Record<string, string>, unitCny: number) => {
    if (!product || submitted.current || !Number.isFinite(unitCny) || unitCny <= 0 ||
      !Number.isSafeInteger(quantity) || !validateMOQ(moqRules, quantity).valid) return;
    // Cart requires login (product decision 2026-10-03): a guest cannot put a
    // captured listing into the cart. Staff are authenticated users, so this
    // never blocks a sourcing workflow.
    if (!authUser) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setShowReviewSheet(false);
      onClose();
      router.push({ pathname: "/(auth)/login", params: { resume: "1" } });
      return;
    }
    submitted.current = true;
    const title = name.trim() || listing.title;
    const unitUsd = unitCny / rate;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // Feed the admin sourcing mission-control (local-first, syncs to sourcing_requests when online)
    void saveSourcingCapture({
      id: "src-" + Date.now(),
      marketplace: listing.platform || "1688",
      product_url: listing.url,
      product_description: name.trim() || listing.title,
      quantity,
      destination_city: "",
      price_cny: unitCny,
      price_usd: unitUsd,
      images: listing.image ? [listing.image] : [],
      selected_options: choices,
      status: "pending",
      created_at: new Date().toISOString(),
      synced: false,
    });
    addItem({
      ...product, moq: moqRules.productMoq, price_cny_min: unitCny, price_cny_max: unitCny,
      price_usd_estimated: unitUsd,
    }, quantity, choices, {
      estimated_kg: Number(estKg) > 0 ? Number(estKg) : undefined,
      estimated_cbm: Number(estCbm) > 0 ? Number(estCbm) : undefined,
      exchange_rate: rate,
    });
    setShowReviewSheet(false);
    onClose();
    Alert.alert(so ? "Dambiisha ayaa lagu daray" : "Added to cart", title.slice(0, 60) + " × " + quantity, [
      { text: so ? "Sii wad" : "Keep shopping", style: "cancel" },
      { text: so ? "Eeg dambiisha" : "View cart", onPress: () => router.push("/cart") },
    ]);
  };

  const handleReview = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setShowReviewSheet(true);
  };

  const handleAskSmallerQty = () => {
    const link = productLink(
      (so ? "Waxaan rabaa tiro ka yar " : "I would like a smaller quantity of ") +
      (name.trim() || listing.title) + " · " + listing.platform + " #" + listing.sourceId
    );
    if (link) void Linking.openURL(link);
  };

  return (
    <>
      <BottomSheet visible={visible && !showReviewSheet} onClose={onClose} height={620}>
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}>
          {/* Captured preview */}
          <View style={styles.previewRow}>
            {listing.image ? (
              <Image source={{ uri: listing.image }} style={styles.thumb} contentFit="cover" transition={120} cachePolicy="memory-disk" />
            ) : null}
            <View style={styles.previewInfo}>
              <Text style={styles.previewTitle} numberOfLines={2}>{listing.title}</Text>
              <Text style={styles.priceLine}>
                <Text style={styles.priceCny}>¥{unit.toFixed(2)}</Text>
                <Text style={styles.priceSep}>  ·  </Text>
                <Text style={styles.priceUsd}>${(unit / rate).toFixed(2)}</Text>
              </Text>
              <Text style={styles.sourceTag}>{listing.platform.toUpperCase()}</Text>
            </View>
          </View>
          <View style={styles.block}>
            <Text style={styles.blockLabel}>{so ? "Magaca alaabta" : "Product name"}</Text>
            <TextInput style={styles.name} value={name} placeholder={listing.title} onChangeText={setName}
              accessibilityLabel={so ? "Magaca alaabta" : "Product name"} maxLength={200} />
            <View style={styles.priceEditWrap}>
              <Text style={styles.priceEditLabel}>{so ? "Qiimaha halkii xabbo" : "Unit price (USD)"}</Text>
              <View style={styles.priceEditRow}>
                <Text style={styles.priceEditPrefix}>$</Text>
                <TextInput
                  style={styles.priceEditInput}
                  selectTextOnFocus
                  accessibilityLabel={so ? "Qiimaha halkii xabbo" : "Unit price (USD)"}
                  value={tier && !edited ? (unit / rate).toFixed(2) : usdInput}
                  onChangeText={(t) => {
                    const clean = t.trim().replace(",", ".");
                    if (!/^\d{0,9}(?:\.\d{0,2})?$/.test(clean)) return;
                    setEdited(true);
                    setUsdInput(clean);
                    setPriceCny(Number(clean) * rate || 0);
                  }}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={COLORS.gray400}
                />
              </View>
              <Text style={styles.priceEditHint}>
                {usd > 0 ? (edited ? (so ? "Qiimaha aad gelisay" : "Your price") : (so ? "Qiimaha iibiyaha" : "Supplier price")) :
                  (so ? "Geli qiime ka weyn eber" : "Enter a price above zero")}
              </Text>
            </View>
          </View>

          {/* Quantity with MOQ awareness */}
          <View style={styles.block}>
            <Text style={styles.blockLabel}>
              {so ? "Tirada" : "Quantity"}{"  "}
              <Text style={styles.moqHint}>
                ({resolution ? describeMoq(resolution) : "MOQ: " + moqRules.productMoq + " pcs"})
              </Text>
            </Text>

            {/* The detected minimum, its provenance, and the override control */}
            <MoqEvidenceCard
              product={product}
              capturedText={moqText}
              variant="compact"
              onDecision={handleMoqDecision}
              askAi={() =>
                enrichMoqWithAi({
                  productId: product?.id,
                  title: name.trim() || listing.title,
                  marketplace: listing.platform,
                  capturedText: moqText,
                })
              }
            />
            <View style={styles.qtyWrap}>
              <TouchableOpacity
                style={[styles.qtyBtn, qty <= moqRules.productMoq && styles.disabled]}
                onPress={() => qty > moqRules.productMoq && (Haptics.selectionAsync(), setQty(Math.max(moqRules.productMoq, qty - (moqRules.orderIncrement || 1))))}
                disabled={qty <= moqRules.productMoq}
              >
                <Text style={styles.qtyBtnText}>−</Text>
              </TouchableOpacity>
              <TextInput accessibilityLabel={so ? "Tirada" : "Quantity"} style={styles.qtyValue} value={qty ? String(qty) : ""}
                keyboardType="number-pad" selectTextOnFocus maxLength={7}
                onChangeText={(value) => { if (/^\d*$/.test(value)) setQty(Number(value)); }} />
              <TouchableOpacity style={styles.qtyBtn} onPress={() => (Haptics.selectionAsync(), setQty(qty + (moqRules.orderIncrement || 1)))}>
                <Text style={styles.qtyBtnText}>+</Text>
              </TouchableOpacity>
              <View style={styles.qtyQuick}>
                {suggested.slice(0, 4).map((s) => (
                  <TouchableOpacity key={s} style={[styles.qtyChip, qty === s && styles.qtyChipActive]} onPress={() => setQty(s)}>
                    <Text style={[styles.qtyChipText, qty === s && styles.qtyChipTextActive]}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            {!validation.valid ? (
              <View style={styles.validationRow}>
                <Text style={styles.validationText}>{validation.message}</Text>
                {validation.suggestedQty ? (
                  <TouchableOpacity onPress={() => setQty(validation.suggestedQty!)} style={styles.fixBtn}>
                    <Text style={styles.fixBtnText}>Use {validation.suggestedQty}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : tier && !edited ? (
              <View style={styles.tierRow}>
                <Text style={styles.tierText}>
                  {tier.label || "Tier"} price: ${(tier.priceCny / rate).toFixed(2)}/pc
                  {moqRules.packs?.[0]
                    ? "  ·  sold in " +
                      moqRules.packs[0].packLabel +
                      "s of " +
                      moqRules.packs[0].piecesPerPack
                    : ""}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Estimated weight / volume (for shipping quote) */}
          <View style={styles.block}>
            <Text style={styles.blockLabel}>{so ? "Halkii xabbo" : "Per item"} <Text style={styles.optional}>{so ? "(ikhtiyaari)" : "(optional)"}</Text></Text>
            <View style={styles.wtRow}>
              <View style={styles.wtField}>
                <TextInput
                  style={styles.wtInput}
                  placeholder={so ? "Miisaan" : "Weight"}
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="decimal-pad"
                  value={estKg}
                  onChangeText={value => { const n = value.replace(",", "."); if (/^\d{0,7}(\.\d{0,5})?$/.test(n)) setEstKg(n); }}
                />
                <Text style={styles.wtUnit}>kg</Text>
              </View>
              <View style={styles.wtField}>
                <TextInput
                  style={styles.wtInput}
                  placeholder={so ? "Mugga" : "Volume"}
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="decimal-pad"
                  value={estCbm}
                  onChangeText={value => { const n = value.replace(",", "."); if (/^\d{0,7}(\.\d{0,5})?$/.test(n)) setEstCbm(n); }}
                />
                <Text style={styles.wtUnit}>CBM</Text>
              </View>
            </View>
          </View>

          {/* Smart specs — AI-read variants appear as tappable option chips */}
          <View style={styles.block}>
            <Text style={styles.blockLabel}>
              {so ? "Faahfaahinta alaabta" : "Product options"}
            </Text>
            {/* AI variant chips (from AI Scan): one group per label */}
            {(listing?.aiVariants ?? []).map((group) => (
              <View key={group.label} style={{ marginBottom: 10 }}>
                <Text style={styles.specGroupLabel}>{group.label}</Text>
                <View style={styles.chipRow}>
                  {group.options.map((opt) => {
                    const key = group.label;
                    const selected =
                      (specs[key] || "").toLowerCase() === String(opt).toLowerCase();
                    return (
                      <TouchableOpacity
                        key={opt}
                        style={[styles.optChip, selected && styles.optChipActive]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setSpecs((p) => {
                            const n = { ...p };
                            if (selected) delete n[key];
                            else n[key] = String(opt);
                            return n;
                          });
                        }}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.optChipText, selected && styles.optChipTextActive]}>
                          {opt}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ))}
            {/* Manual spec tabs — always available as fallback */}
            <ScrollView
              horizontal showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.specTabs}
            >
              {COMMON_SPECS.map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.specTab, activeSpec === s && styles.specTabActive]}
                  onPress={() => { setActiveSpec(s); Haptics.selectionAsync(); }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.specTabText, activeSpec === s && styles.specTabTextActive]}>{s}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={styles.specInputRow}>
              <TextInput
                style={styles.specInput}
                placeholder={`Enter ${activeSpec.toLowerCase()} (e.g. Red / XL / ABS)`}
                placeholderTextColor={COLORS.textMuted}
                value={specs[activeSpec] || ""}
                onChangeText={(t) => setSpecs((p) => ({ ...p, [activeSpec]: t }))}
              />
              {!!specs[activeSpec] && (
                <TouchableOpacity onPress={() => setSpecs((p) => { const n = { ...p }; delete n[activeSpec]; return n; })} style={styles.clearBtn}>
                  <Text style={styles.clearText}>{so ? "Tirtir" : "Clear"}</Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.addedSpecs}>
              {Object.entries(specs).filter(([, v]) => !!v).map(([k, v]) => (
                <View key={k} style={styles.specChip}>
                  <Text style={styles.specChipLabel}>{k}:</Text>
                  <Text style={styles.specChipValue}>{v}</Text>
                </View>
              ))}
              {Object.values(specs).filter(Boolean).length === 0 && (
                <Text style={styles.noSpecs}>{so ? "Dooro midab ama cabbir haddii loo baahdo." : "Choose a colour or size if needed."}</Text>
              )}
            </View>
          </View>

          {/* Total */}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{so ? "Wadarta alaabta" : "Goods subtotal"}</Text>
            <Text style={styles.totalValue}>${(unit * qty / rate).toFixed(2)}</Text>
          </View>

          {/* Actions */}
          <View style={styles.actionRow}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} activeOpacity={0.7}>
              <Text style={styles.cancelText}>{so ? "Ka noqo" : "Cancel"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.addBtn, !ready && styles.disabled]}
              onPress={() => handleAdd(qty, specs, unit)}
              disabled={!ready}
              activeOpacity={0.8}
            >
              <Text style={styles.addText}>{so ? "Ku dar dambiisha" : "Add to cart"} · {qty}</Text>
            </TouchableOpacity>
          </View>

          {/* Full review sheet trigger */}
          <TouchableOpacity style={[styles.reviewBtn, !ready && styles.disabled]} disabled={!ready} onPress={handleReview} activeOpacity={0.8}>
            <Text style={styles.reviewBtnText}>{so ? "Eeg kharashka iyo tirada ugu yar" : "Review costs and minimum quantity"}</Text>
          </TouchableOpacity>
        </ScrollView>
      </BottomSheet>

      {/* 5-section product review sheet — resolves the same capture, no second parser */}
      {visible && showReviewSheet && <ProductReviewSheet
        visible
        initialQuantity={qty}
        initialOptions={specs}
        manualPrice={edited}
        product={product}
        capturedText={moqText}
        onClose={() => setShowReviewSheet(false)}
        onAddToCart={handleAdd}
        onAskSmallerQty={handleAskSmallerQty}
        onMoqConfirmed={handleMoqDecision}
      />}
    </>
  );
}

const styles = StyleSheet.create({
  // preview
  previewRow: { flexDirection: "row", gap: SPACING.md, paddingBottom: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  thumb: { width: 84, height: 84, borderRadius: RADIUS.md, backgroundColor: COLORS.gray100 },
  previewInfo: { flex: 1, justifyContent: "center" },
  previewTitle: { fontSize: 14, fontFamily: FONTS.semibold, color: COLORS.black, lineHeight: 19 },
  priceLine: { marginTop: 6 },
  priceCny: { fontSize: 15, fontFamily: FONTS.bold, color: COLORS.textSecondary },
  priceSep: { fontSize: 13, color: COLORS.gray400 },
  priceUsd: { fontSize: 15, fontFamily: FONTS.bold, color: COLORS.primary },
  sourceTag: { marginTop: 6, alignSelf: "flex-start", backgroundColor: COLORS.softOrange, paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.pill },
  // price edit
  name: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, marginBottom: 12, paddingHorizontal: 12, minHeight: 46, color: COLORS.black },
  priceEditWrap: { gap: 3 },
  priceEditLabel: { fontSize: 10, fontFamily: FONTS.semibold, color: COLORS.textSecondary, textTransform: "uppercase", letterSpacing: 0.5 },
  priceEditRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, paddingHorizontal: SPACING.sm, height: 46, marginTop: 4, backgroundColor: COLORS.gray50 },
  priceEditPrefix: { fontSize: 14, fontFamily: FONTS.bold, color: COLORS.textSecondary, marginRight: 2 },
  priceEditInput: { fontSize: 15, fontFamily: FONTS.bold, color: COLORS.primary, flex: 1, padding: 0 },
  priceEditHint: { fontSize: 10, color: COLORS.textSecondary, marginTop: 3 },
  // block
  block: { paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border, marginBottom: SPACING.sm },
  blockLabel: { fontSize: 13, fontFamily: FONTS.bold, color: COLORS.black, marginBottom: SPACING.sm },
  optional: { fontSize: 11, fontFamily: FONTS.regular, color: COLORS.textSecondary },
  moqHint: { fontSize: 11, fontFamily: FONTS.medium, color: COLORS.primary },
  // qty
  qtyWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACING.md },
  qtyBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.warmWhite },
  qtyBtnText: { fontSize: 20, fontFamily: FONTS.bold, color: COLORS.black },
  qtyValue: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, flex: 1, minHeight: 44, textAlign: "center" },
  disabled: { opacity: 0.4 },
  qtyQuick: { flexDirection: "row", gap: 6, width: "100%", flexWrap: "wrap" },
  qtyChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADIUS.pill, backgroundColor: COLORS.gray100 },
  qtyChipActive: { backgroundColor: COLORS.primary },
  qtyChipText: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  qtyChipTextActive: { color: COLORS.white },
  // MOQ validation and tier
  validationRow: { marginTop: SPACING.sm, backgroundColor: COLORS.errorBg, borderRadius: RADIUS.md, padding: SPACING.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  validationText: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.error, flex: 1 },
  fixBtn: { backgroundColor: COLORS.white, paddingHorizontal: SPACING.sm, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.error, marginLeft: SPACING.sm },
  fixBtnText: { fontSize: 11, fontFamily: FONTS.semibold, color: COLORS.error },
  tierRow: { marginTop: SPACING.sm, backgroundColor: COLORS.successBg, borderRadius: RADIUS.md, padding: SPACING.sm },
  tierText: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.success },
  // specs
  specTabs: { gap: SPACING.sm, paddingBottom: SPACING.sm },
  specTab: { paddingHorizontal: SPACING.md, paddingVertical: 7, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  specTabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  specTabText: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  specTabTextActive: { color: COLORS.white },
  specInputRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  specInput: { flex: 1, height: 44, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: SPACING.md, fontSize: 14, color: COLORS.black, backgroundColor: COLORS.white },
  clearBtn: { paddingHorizontal: SPACING.sm, paddingVertical: 6 },
  clearText: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.primary },
  addedSpecs: { marginTop: SPACING.sm },
  specChip: { flexDirection: "row", backgroundColor: COLORS.gray50, borderRadius: RADIUS.pill, paddingHorizontal: SPACING.md, paddingVertical: 5, marginRight: 6, alignSelf: "flex-start", marginBottom: 4 },
  specChipLabel: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary, marginRight: 4 },
  specChipValue: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.black },
  noSpecs: { fontSize: 12, color: COLORS.textSecondary },
  // weight / cbm
  wtRow: { flexDirection: "row", gap: SPACING.md },
  wtField: { flex: 1, flexDirection: "row", alignItems: "center" },
  wtInput: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    fontSize: 14,
    color: COLORS.black,
    backgroundColor: COLORS.white,
  },
  wtUnit: { marginLeft: 6, fontSize: 13, color: COLORS.textSecondary, fontFamily: FONTS.semibold },
  // total
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: SPACING.sm },
  totalLabel: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  totalValue: { fontSize: 22, fontFamily: FONTS.bold, color: COLORS.black },
  // actions
  actionRow: { flexDirection: "row", gap: SPACING.md, paddingTop: SPACING.sm },
  cancelBtn: { flex: 1, height: 50, borderRadius: RADIUS.lg, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.white },
  cancelText: { fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  addBtn: { flex: 2, height: 50, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center" },
  addText: { fontSize: 15, fontFamily: FONTS.bold, color: COLORS.white },
  // review sheet trigger
  reviewBtn: {
    height: 48,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.softOrange,
    marginTop: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  reviewBtnText: {
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: COLORS.primary,
  },

  // ---- AI variant chips ----
  specGroupLabel: {
    fontSize: 12,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  optChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  optChipActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary + "14",
  },
  optChipText: {
    fontSize: 12,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  optChipTextActive: {
    color: COLORS.primary,
    fontFamily: FONTS.semibold,
  },
});
