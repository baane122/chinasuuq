import { GlassPressable } from "@/components/ui/Glass";
import React, { useCallback, useMemo, useSyncExternalStore } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { ArrowUpRight, Heart } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { COLORS, FONTS } from "@/lib/theme";
import { indexPicks, savedPickList } from "@/lib/pickCatalog";
import { SOMALIA_PICKS, type SomaliaPick } from "@/lib/somaliaPicks";

export const pickIndex = indexPicks(SOMALIA_PICKS);
const accounts = new Map<string, ReturnType<typeof savedPickList>>();

function savedFor(owner: string) {
  let list = accounts.get(owner);
  if (!list) {
    list = savedPickList(AsyncStorage, "chinasuuq:picks:" + owner, id => pickIndex.byId.has(id));
    accounts.set(owner, list);
  }
  return list;
}

export function useSavedPicks() {
  const owner = useAuthStore(s => s.user?.id ?? "guest");
  const { locale } = useI18n();
  const list = savedFor(owner);
  const ids = useSyncExternalStore(list.subscribe, list.read, list.read);
  const items = useMemo(() => ids.map(id => pickIndex.byId.get(id)!), [ids]);
  const toggle = useCallback(async (id: string) => {
    try {
      await list.toggle(id);
      void Haptics.selectionAsync();
    } catch {
      Alert.alert(locale === "so" ? "Kaydintu way fashilantay" : "Couldn’t update saved picks",
        locale === "so" ? "Isku day mar kale." : "Check device storage and try again.");
    }
  }, [list, locale]);
  return useMemo(() => ({ ids, items, toggle }), [ids, items, toggle]);
}

type Saved = ReturnType<typeof useSavedPicks>;

export function PickHeart({ item, saved }: { item: SomaliaPick; saved: Saved }) {
  const so = useI18n().locale === "so";
  const on = saved.ids.includes(item.id);
  return (
    <GlassPressable accessibilityRole="button" accessibilityState={{ selected: on }}
      accessibilityLabel={(on ? so ? "Ka saar" : "Unsave" : so ? "Kaydi" : "Save") + " " + (so ? item.titleSo : item.title)}
      onPress={() => void saved.toggle(item.id)} style={({pressed}) => [styles.heart, pressed && styles.pressed]}>
      <Heart size={19} strokeWidth={1.9} color={on ? COLORS.error : COLORS.black} fill={on ? COLORS.error : "transparent"} />
    </GlassPressable>
  );
}

export function PickCard({ item, saved }: { item: SomaliaPick; saved: Saved }) {
  const router = useRouter();
  const so = useI18n().locale === "so";
  const title = so ? item.titleSo : item.title;
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={title}
        style={({pressed}) => [styles.main, pressed && styles.pressed]}
        onPress={() => router.push({pathname: "/product/[id]", params: {id: item.id}})}>
        <Image source={item.image} contentFit="cover" recyclingKey={item.id} style={styles.photo} />
        <View style={styles.text}>
          <Text style={styles.category} numberOfLines={3}>{so ? item.categorySo : item.category}</Text>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          <View style={styles.priceRow}>
            <Text style={styles.price}>{so ? "Weydii qiimaha" : "Get a quote"}</Text>
            <ArrowUpRight size={16} color={COLORS.primaryDark} />
          </View>
        </View>
      </Pressable>
      <View style={styles.overlay}><PickHeart item={item} saved={saved} /></View>
    </View>
  );
}

function PickRail({items, saved}: {items: readonly SomaliaPick[]; saved: Saved}) {
  const { width } = useWindowDimensions();
  const size = Math.min(202, Math.max(148, Math.round(width * .415)));
  return <FlatList horizontal data={items} keyExtractor={item => item.id}
    showsHorizontalScrollIndicator={false} snapToInterval={size + 12} decelerationRate="fast"
    initialNumToRender={4} maxToRenderPerBatch={4} windowSize={4}
    renderItem={({item}) => <View style={{ width: size, marginRight: 12 }}><PickCard item={item} saved={saved} /></View>} />;
}

export function SavedPicks({ saved }: { saved: Saved }) {
  const so = useI18n().locale === "so";
  if (!saved.items.length) return null;
  return (
    <View style={styles.saved}>
      <Text accessibilityRole="header" style={[styles.heading, {flex: 0}]}>{so ? "Ku kaydsan qalabkan" : "Saved on this device"}</Text>
      <PickRail items={saved.items} saved={saved} />
    </View>
  );
}

// The first pass through the collection features one item from each category.
const featured = pickIndex.categories.map(c => SOMALIA_PICKS.find(p => p.slug === c.id)!);

export function TopPicks() {
  const saved = useSavedPicks();
  const router = useRouter();
  const so = useI18n().locale === "so";
  if (!featured.length) return null;
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.heading}>{so ? "Fikrado aad qiime u dalban karto" : "Sourcing ideas"}</Text>
        <Pressable accessibilityRole="button" style={styles.all} onPress={() => router.push({pathname: "/search", params: { tab: "picks" }})}>
          <Text style={styles.allLabel}>{so ? "Dhammaan" : "View all"}</Text>
          <ArrowUpRight size={16} color={COLORS.primaryDark} />
        </Pressable>
      </View>
      <Text style={styles.caption}>{so ? "Sawirro tusaale ah. Weydii qiimaha iyo helitaanka." : "Illustrations only. Ask for pricing and availability."}</Text>
      <PickRail saved={saved} items={featured} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingLeft: 16, marginBottom: 22 },
  caption: { marginTop: -3, marginBottom: 10, paddingRight: 16, color: COLORS.textSecondary, fontSize: 12, lineHeight: 17, fontFamily: FONTS.regular },
  saved: { gap: 12, marginBottom: 26 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 16, marginBottom: 4 },
  heading: { flex: 1, fontFamily: FONTS.bold, fontSize: 20, color: COLORS.black, letterSpacing: -.7 },
  all: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 4 },
  allLabel: { fontFamily: FONTS.semibold, fontSize: 13, color: COLORS.black },
  card: { flex: 1, backgroundColor: COLORS.white, borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border, borderRadius: 17, overflow: "hidden" },
  pressed: { opacity: .72 },
  main: { flex: 1 },
  photo: { width: "100%", aspectRatio: 1, backgroundColor: COLORS.softOrange },
  overlay: { position: "absolute", top: 4, right: 4 },
  heart: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(255,255,255,.94)" },
  text: { flex: 1, padding: 12, gap: 5 },
  category: { fontFamily: FONTS.medium, color: COLORS.gray600, fontSize: 11 },
  title: { flex: 1, fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 18, minHeight: 36,
    color: COLORS.black, letterSpacing: -.35 },
  priceRow: { flexDirection: "row", gap: 4, alignItems: "center", marginTop: 3 },
  price: { flexShrink: 1, fontSize: 12, fontFamily: FONTS.semibold, color: COLORS.black },
});
