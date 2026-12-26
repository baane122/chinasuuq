import React, { useCallback, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { getFavorites, toggleFavorite } from "@/db";
import { useAuthStore } from "@/store/auth";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS, SPACING } from "@/lib/theme";
import type { Product } from "@/types";
import { ProductCard } from "./ProductCard";
import { selectPopularPicks } from "./popularSelection";

export function PopularPicks({ products, columns = 2 }: { products: Product[]; columns?: 2 | 3 | 4 }) {
  const userId = useAuthStore((s) => s.user?.id);
  const picks = useMemo(() => selectPopularPicks(products), [products]);
  if (!picks.length) return null;
  // Never display one user's saved state to a second signed-in user.
  return <Shelf key={userId ?? "guest"} userId={userId} products={picks} columns={columns} />;
}

function Shelf({ userId, products, columns }: { userId?: string; products: Product[]; columns: 2 | 3 | 4 }) {
  const router = useRouter();
  const { locale } = useI18n();
  const so = locale === "so";
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const pending = useRef(new Set<string>());
  const changed = useRef(new Set<string>());

  // One session-scoped read on focus, not a database request from every card.
  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true;
    changed.current.clear();
    getFavorites(userId).then((favorites) => {
      if (!active) return;
      const ids = new Set(favorites.map((item) => item.id));
      const updated = new Set(changed.current);
      setSaved((current) => {
        const next = new Set(ids);
        for (const id of updated) {
          if (current.has(id)) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    }).catch(() => { /* Keep the last known result when a refresh fails. */ });
    return () => { active = false; };
  }, [userId]));

  const toggle = useCallback(async (id: string) => {
    if (!userId) {
      Alert.alert(
        so ? "Soo gal si aad u kaydiso" : "Sign in to save",
        so ? "Soo gal si aad alaabtan u kaydiso." : "Sign in to add this item to your saved products.",
        [
          { text: so ? "Ka noqo" : "Cancel", style: "cancel" },
          { text: so ? "Soo gal" : "Sign in", onPress: () => router.push("/(auth)/login") },
        ],
      );
      return;
    }
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setBusy(new Set(pending.current));
    try {
      const active = await toggleFavorite(userId, id);
      changed.current.add(id);
      setSaved((current) => {
        const next = new Set(current);
        if (active) next.add(id);
        else next.delete(id);
        return next;
      });
    } catch {
      Alert.alert(so ? "Mar kale isku day" : "Please try again");
    } finally {
      pending.current.delete(id);
      setBusy(new Set(pending.current));
    }
  }, [router, so, userId]);

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={styles.title}>
          {so ? "Alaabta caanka ah" : "Popular picks"}
        </Text>
        <TouchableOpacity style={styles.more} accessibilityRole="button" onPress={() => router.push("/search")}>
          <Text style={styles.link}>{so ? "Dhammaan" : "See all"}</Text>
          <ChevronRight size={15} color={COLORS.primaryDark} />
        </TouchableOpacity>
      </View>
      {/* Bounded at ten items. The parent list keeps exclusive vertical scrolling. */}
      <View style={[styles.grid, { columnGap: columns === 2 ? "3%" : "2%" }]}>
        {products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            columns={columns}
            pick={{ saved: saved.has(product.id), saving: busy.has(product.id), toggle }}
            onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: SPACING.lg, marginTop: 6 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 },
  title: { flexShrink: 1, fontSize: 20, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -0.8 },
  more: { flexDirection: "row", alignItems: "center", gap: 1, minHeight: 44 },
  link: { fontSize: 12, color: COLORS.primaryDark, fontFamily: FONTS.semibold },
  grid: { flexDirection: "row", flexWrap: "wrap" },
});
