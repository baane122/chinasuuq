import { useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { ArrowLeft, ImageOff, MessageCircle } from "lucide-react-native";
import type { Listing, SearchResult } from "@/lib/marketApi";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";
import { GlassPressable } from "@/components/ui/Glass";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { MarketChoice, MarketLogo, names, type Selection } from "./SearchMarkets";

const stateLabels: Record<string, [string, string]> = {
  "no-match": ["No matches", "Lama helin"],
  unavailable: ["Unavailable", "Lama heli karo"],
  "source-off": ["Not connected", "Kuma xirna"],
  unsupported: ["Not supported", "Lama taageero"],
  "allowance-stop": ["Limit reached", "Xadkii waa la gaaray"],
  busy: ["Busy", "Mashquul"],
  "photo-off": ["Photo search off", "Sawirku waa xiran yahay"],
  results: ["Results", "Natiijooyin"],
};

function ListingImage({ item, large }: { item: Listing; large?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const reduced = usePrefersReduceMotion();
  const { locale } = useI18n();
  const available = item.image?.startsWith("https://") && failed !== item.image;
  return (
    <View style={[styles.art, large && styles.largeArt, large && !available && styles.unavailableArt]}>
      {available && item.image ? (
        <Image
          source={{ uri: item.image }} style={StyleSheet.absoluteFill} contentFit="contain"
          transition={reduced ? 0 : 120} recyclingKey={item.market + ":" + item.id} onError={() => setFailed(item.image)}
        />
      ) : (
        <>
          <ImageOff color="#987765" size={26} />
          {large && <Text style={styles.small}>{locale === "so" ? "Sawir ma jiro" : "Photo unavailable"}</Text>}
        </>
      )}
    </View>
  );
}

type Props = {
  unified?: boolean;
  result: SearchResult;
  selected: Listing | null;
  setSelected: (item: Listing | null) => void;
  onDraft: (item?: Listing) => void;
  onBack: () => void;
};

export function SearchResults({ unified, result, selected, setSelected, onDraft, onBack }: Props) {
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const { width, fontScale } = useWindowDimensions();
  const single = width < 350 || fontScale > 1.3;
  const [filter, setFilter] = useState<Selection>("auto");
  const groups = result.sources.filter((s) => filter === "auto" || filter === s.market);
  const rows: Listing[] = [];
  // Round-robin the suppliers. Switching filters only changes this projection.
  const length = Math.max(0, ...groups.map((s) => s.items.length));
  for (let i = 0; i < length; i++) {
    for (const source of groups) if (source.items[i]) rows.push(source.items[i]);
  }

  function price(item: Listing) {
    const amount = item.indicativeFrom;
    if (!amount || !Number.isFinite(amount) || amount <= 0 || !["CNY", "USD"].includes(item.currency)) {
      return l("Price on request", "Weydii qiimaha");
    }
    return l("From ", "Laga bilaabo ") + (item.currency === "CNY" ? "¥" : "$")
      + amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  }

  const note = l("Prices are estimates. Request a quote to confirm stock, minimums and shipping.",
    "Qiimuhu waa qiyaas. Codso qiime si loo hubiyo kaydka, tirada ugu yar iyo rarista.");
  const draftButton = (item?: Listing) => (
    <GlassPressable tone={selected ? "primary" : "peach"} style={styles.quote} onPress={() => onDraft(item)}
      accessibilityLabel={item ? l("Ask for quote", "Codso qiime") + " · " + item.title : l("Draft a request", "Qor codsi")}>
      <MessageCircle size={16} color={selected ? COLORS.black : COLORS.primaryDark} />
      <Text style={[styles.quoteText, selected && styles.mainQuote]}>{item ? l("Ask for quote", "Codso qiime") : l("Draft a request", "Qor codsi")}</Text>
    </GlassPressable>
  );

  if (selected) {
    const source = result.sources.find((s) => s.market === selected.market);
    const pairs = [
      [l("Product ID", "Lambarka alaabta"), selected.id],
      [l("Supplier", "Iibiyaha"), selected.seller],
      [l("Minimum order", "Tirada ugu yar"), selected.minimum],
      [source?.cached ? l("Cached", "La kaydiyey") : l("Retrieved", "La helay"), source?.fetchedAt ? new Date(source.fetchedAt).toLocaleString() : null],
    ];
    return (
      <ScrollView contentContainerStyle={styles.detail}>
        <View style={styles.line}>
          <MarketLogo market={selected.market} size={24} />
          <Text style={styles.title}>{names[selected.market]}</Text>
        </View>
        <ListingImage item={selected} large />
        <Text selectable style={styles.title}>{selected.title}</Text>
        <Text style={styles.price}>{price(selected)}</Text>
        {pairs.map(([label, value]) => value != null && value !== "" ? (
          <View style={styles.property} key={String(label)}>
            <Text style={styles.small}>{label}</Text>
            <Text selectable style={styles.value}>{value}</Text>
          </View>
        ) : null)}
        <Text style={styles.note}>{note}</Text>
        {draftButton(selected)}
      </ScrollView>
    );
  }

  const allOff = !groups.length || groups.every((s) => s.state === "source-off");
  const none = groups.every((s) => s.state === "no-match");
  const photoOff = result.kind === "photo" && groups.every((s) => ["source-off", "unsupported", "photo-off"].includes(s.state));
  const reason = allOff ? l("Markets aren’t connected yet", "Suuqyada weli kuma xirna")
    : none ? l("No matches found", "Wax u dhigma lama helin")
    : photoOff ? l("Photo search is unavailable", "Sawir ku raadinta lama heli karo")
    : l("Some markets are unavailable", "Suuqyada qaar lama heli karo");

  return (
    <FlatList
      key={single ? "list" : "grid"}
      data={rows}
      numColumns={single ? 1 : 2}
      keyExtractor={(item) => item.market + ":" + item.id}
      contentContainerStyle={styles.content}
      columnWrapperStyle={single ? undefined : styles.columns}
      ListHeaderComponent={
        <View style={styles.header}>
          {!unified && result.sources.length > 1 && (
            <MarketChoice value={filter} onChange={setFilter} available={result.sources.map((s) => s.market)} />
          )}
          {groups.map((s) => (
            <View style={styles.sourceLine} key={s.market}>
              <MarketLogo market={s.market} size={18} />
              <Text style={styles.source}>{names[s.market]}</Text>
              <Text style={styles.small}>
                {s.state === "results" ? s.items.length + " · " + (s.cached ? l("Cached", "La kaydiyey") : l("Results", "Natiijooyin"))
                  : l(...(stateLabels[s.state] ?? stateLabels.unavailable))}
              </Text>
            </View>
          ))}
          {rows.length > 0 && <Text style={styles.note}>{note}</Text>}
        </View>
      }
      ListEmptyComponent={
        <View style={styles.empty}>
          <Text style={styles.title}>{reason}</Text>
          <Text style={styles.note}>{l("You can prepare a request for ChinaSuuq.", "Diyaari codsi aad u dirto ChinaSuuq.")}</Text>
          {draftButton()}
          <GlassPressable style={styles.change} onPress={onBack}>
            <ArrowLeft size={17} color={COLORS.black} />
            <Text style={styles.source}>{unified ? l("Show catalogue", "Eeg liiska") : l("New search", "Raadi mar kale")}</Text>
          </GlassPressable>
        </View>
      }
      renderItem={({ item }) => (
        <View style={[styles.card, single && styles.fullCard]}>
          <TouchableOpacity accessibilityRole="button" style={styles.body} onPress={() => setSelected(item)}>
            <ListingImage item={item} />
            <View style={styles.line}>
              <MarketLogo market={item.market} size={16} />
              <Text style={styles.small}>{names[item.market]}</Text>
            </View>
            <Text style={styles.name} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.price}>{price(item)}</Text>
            <Text style={styles.small} numberOfLines={2}>
              {item.minimum ? l("Min. ", "Ugu yaraan ") + item.minimum : l("Confirm minimum", "Hubi tirada")}
            </Text>
          </TouchableOpacity>
          {draftButton(item)}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 17, paddingBottom: 42 },
  header: { gap: 10, marginVertical: 14 },
  line: { flexDirection: "row", alignItems: "center", gap: 7 },
  sourceLine: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  source: { flexShrink: 1, color: "#32241A", fontSize: 13, fontFamily: FONTS.semibold },
  small: { flexShrink: 1, color: "#67594E", fontSize: 12, fontFamily: FONTS.medium },
  title: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 19, letterSpacing: -0.5 },
  note: { fontFamily: FONTS.regular, color: "#65594D", fontSize: 13, lineHeight: 19 },
  columns: { gap: 12, marginBottom: 14 },
  card: { flex: 1, maxWidth: "49%", gap: 9, padding: 9, backgroundColor: COLORS.white, borderWidth: 1, borderColor: "#F1E3D6", borderRadius: 21 },
  fullCard: { maxWidth: "100%", marginBottom: 14 },
  body: { flex: 1, gap: 7 },
  art: { width: "100%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 14, overflow: "hidden", backgroundColor: "#FAF5F0" },
  largeArt: { aspectRatio: 1.2, backgroundColor: COLORS.white, borderRadius: 23 },
  unavailableArt: { aspectRatio: 2.8, minHeight: 100, gap: 8, borderWidth: 1, borderColor: COLORS.border },
  name: { fontSize: 14, fontFamily: FONTS.medium, color: "#221E19" },
  price: { marginTop: "auto", color: "#B33900", fontSize: 16, fontFamily: FONTS.bold, letterSpacing: -0.45 },
  quote: { gap: 5, flexDirection: "row", alignItems: "center", justifyContent: "center", borderRadius: 24, padding: 7, minHeight: 44 },
  mainQuote: { color: COLORS.black, fontSize: 15, paddingVertical: 7 },
  quoteText: { textAlign: "center", color: COLORS.primaryDark, fontSize: 12.5, fontFamily: FONTS.bold, flexShrink: 1 },
  detail: { gap: 14, padding: 20, paddingBottom: 40 },
  property: { flexDirection: "row", gap: 12, alignItems: "center", justifyContent: "space-between", borderTopColor: "#F0E0D2", borderTopWidth: 1, paddingTop: 13 },
  value: { textAlign: "right", flex: 1, fontFamily: FONTS.semibold, fontSize: 13, color: "#2B211A" },
  empty: { gap: 14, paddingVertical: 25 },
  change: { minHeight: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
});
