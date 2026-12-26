import React, { useMemo } from "react";
import { View, Text, StyleSheet } from "react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { formatUSD, formatCNY } from "@/lib/utils";
import { DEFAULT_CNY_PER_USD } from "@/lib/exchange";
import type { PriceTier } from "@/lib/moq";

interface PriceTableProps {
  /** Supplier price ladder from moqOrderRules(); may be empty. */
  tiers: PriceTier[];
  /** Base wholesale unit price when no ladder was read from the listing. */
  fallbackUnitCny: number;
  /** The quantity currently selected — its row is highlighted. */
  qty: number;
  /** Live CNY per 1 USD from useFx(); used only to derive estimates. */
  cnyPerUsd: number;
  locale: "en" | "so";
}

/**
 * MOQ, the price ladder and the running total in one table — the piece a B2B
 * buyer actually decides from. The yuan column is the listing's own wholesale
 * price (the fact); every dollar column is derived from it at the live FX rate
 * and printed with a leading "≈" plus a footnote, so an estimate is never dressed
 * up as an official USD price (the project's honesty rule).
 */
export default function PriceTable({ tiers, fallbackUnitCny, qty, cnyPerUsd, locale }: PriceTableProps) {
  // Same sane band the FX store uses: a flipped/stale rate can't render ¥1 as
  // $10k. The fallback is the shared constant — this used to be a bare 7 while
  // ProductCard and the cart derived the same figure at 6.66, so before the FX
  // store warmed up this table and the hero price disagreed.
  const rate = Math.min(Math.max(Number(cnyPerUsd) || DEFAULT_CNY_PER_USD, 2), 20);

  const rows = useMemo(() => {
    const list =
      tiers.length > 0
        ? tiers
        : fallbackUnitCny > 0
          ? // No ladder was read from the listing, so this is not a "Standard"
            // tier — it is the single unit price we do know. No invented label.
            [{ minQty: 1, maxQty: null, priceCny: fallbackUnitCny } as PriceTier]
          : [];
    return list;
  }, [tiers, fallbackUnitCny]);

  const applicable = useMemo(() => {
    if (rows.length === 0) return null;
    let match: PriceTier | null = null;
    for (const t of rows) {
      if (qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty)) match = t;
    }
    return match;
  }, [rows, qty]);

  const so = locale === "so";

  if (rows.length === 0) return null;

  const unitUsd = (cny: number) => cny / rate;
  // Round to cents: 3 × ¥19.9 at a fractional rate otherwise prints a
  // four-decimal total.
  const totalCny = applicable ? Math.round(applicable.priceCny * qty * 100) / 100 : 0;

  return (
    <View style={s.summary}>
      {!!applicable && (
        <View style={s.priceBox}>
          <View style={s.unit}>
            <Text style={s.label}>{so ? "Halkii xabbo" : "Unit price"}</Text>
            <Text style={s.cny}>{formatCNY(applicable.priceCny)}</Text>
            <Text style={s.fx}>≈ {formatUSD(unitUsd(applicable.priceCny))}</Text>
          </View>
          <View style={s.total} accessibilityLiveRegion="polite">
            <Text style={s.label}>
              {so ? "Wadarta" : "Goods total"} · {qty}
            </Text>
            <Text style={s.totalUsd}>≈ {formatUSD(unitUsd(totalCny))}</Text>
            <Text style={s.fx}>{formatCNY(totalCny)}</Text>
          </View>
        </View>
      )}
      {rows.length > 1 && (
        <View style={s.ladder}>
          <Text style={s.label}>{so ? "Qiimaha jumlada" : "Wholesale prices"}</Text>
          {rows.map((tier, index) => (
            <View key={index} style={[s.step, applicable === tier && s.current]}>
              <Text style={s.range}>
                {tier.maxQty ? tier.minQty + "–" + tier.maxQty : tier.minQty + "+"} {so ? "xabbo" : "pcs"}
              </Text>
              <Text style={s.value}>
                {formatCNY(tier.priceCny)} ≈ {formatUSD(unitUsd(tier.priceCny))}
              </Text>
            </View>
          ))}
        </View>
      )}
      {!applicable && (
        <Text style={s.fx}>{so ? "Xaqiiji qiimaha tiradan." : "Confirm pricing for this quantity."}</Text>
      )}
      <Text style={s.fx}>
        {so
          ? "Qiimaha doolarku waa qiyaas ku salaysan sarifka maanta."
          : "USD estimates use today’s exchange rate."}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  summary: { gap: 9 },
  priceBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 12,
    paddingHorizontal: 13,
    paddingVertical: 14,
    backgroundColor: COLORS.primaryBg,
    borderRadius: 18,
  },
  unit: { gap: 3 },
  label: { fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.textSecondary },
  cny: { fontSize: 18, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -0.4 },
  fx: { fontFamily: FONTS.regular, color: COLORS.textSecondary, fontSize: 12, lineHeight: 17 },
  total: { gap: 3, marginLeft: "auto", alignItems: "flex-end" },
  totalUsd: { fontFamily: FONTS.bold, fontSize: 19, color: COLORS.primaryDark, letterSpacing: -0.5 },
  ladder: { gap: 5 },
  step: {
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 9,
    gap: 7,
    flexWrap: "wrap",
  },
  current: { backgroundColor: COLORS.primaryBg },
  range: { fontSize: 12, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  value: { fontSize: 13, fontFamily: FONTS.semibold, color: COLORS.black },
});
