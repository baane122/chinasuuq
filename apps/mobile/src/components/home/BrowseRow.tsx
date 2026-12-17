import { View, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { SPACING } from "@/lib/theme";
import type { Product } from "@/types";
import type { SomaliaPick } from "@/lib/somaliaPicks";
import { ProductCard } from "./ProductCard";
import { PickCard, useSavedPicks } from "./SavedPicks";

export type BrowseItem = Product | SomaliaPick;

// A single virtual list for both kinds of card. Sorting always applies to
// purchasable listings, with quote-only suggestions after the final listing.
export function browseRows(items: BrowseItem[]) {
  const rows: BrowseItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows;
}

export function BrowseRow({ items, search = false }: { items: BrowseItem[]; search?: boolean }) {
  const router = useRouter();
  const saved = useSavedPicks();
  return (
    <View style={styles.row}>
      {items.map(item => "titleSo" in item ? (
        <View key={item.id} style={styles.pick}><PickCard item={item} saved={saved} /></View>
      ) : (
        <ProductCard key={item.id} product={item} eventKind={search ? "search_click" : "view"}
          onPress={() => router.push({ pathname: "/product/[id]", params: { id: item.id } })} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: SPACING.lg },
  pick: { width: "48%", marginBottom: SPACING.md },
});
