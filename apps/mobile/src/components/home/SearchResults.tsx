import { memo, useCallback, useMemo, useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { ArrowLeft, ImageOff } from "lucide-react-native";
import type { Listing, SearchResult } from "@/lib/marketApi";
import { useFullSupplierTitle } from "@/lib/useEnglishListings";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";
import { GlassPressable } from "@/components/ui/Glass";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { ListingPurchase, ResultsCart } from "./ListingPurchase";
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

const imageFade = { duration: 100, skipOnCacheHit: "all" } as const;

const ListingImage = memo(function ListingImage({ item, large, priority }: {
  item: Listing; large?: boolean; priority?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const reduced = usePrefersReduceMotion();
  const { locale } = useI18n();
  const available = item.image?.startsWith("https://") && failed !== item.image;
  return (
    <View style={[styles.art, large && styles.largeArt, large && !available && styles.unavailableArt]}>
      {available && item.image ? (
        <Image
          source={item.image} style={StyleSheet.absoluteFill} contentFit="contain"
          cachePolicy="memory-disk" priority={large || priority ? "high" : "normal"}
          allowDownscaling enforceEarlyResizing={!large}
          transition={reduced ? 0 : imageFade} recyclingKey={item.image} onError={() => setFailed(item.image)}
        />
      ) : (
        <>
          <ImageOff color="#987765" size={26} />
          {large && <Text style={styles.small}>{locale === "so" ? "Sawir ma jiro" : "Photo unavailable"}</Text>}
        </>
      )}
      {!large && <View style={styles.badge}>
        <MarketLogo market={item.market} size={14} />
        <Text style={styles.badgeName}>{names[item.market]}</Text>
      </View>}
    </View>
  );
});

type Props = {
  unified?: boolean;
  result: SearchResult;
  selected: Listing | null;
  setSelected: (item: Listing | null) => void;
  onCheck: (item: Listing, signal: AbortSignal) => Promise<void>;
  onBack: () => void;
};

type ResultRow = { listing: Listing; fetchedAt?: string | null };
const keyForRow = ({ listing }: ResultRow) => listing.market + ":" + listing.id;

function interleave(groups: SearchResult["sources"]) {
  const rows: ResultRow[] = [];
  // Round-robin the suppliers. Switching filters only changes this projection.
  const length = Math.max(0, ...groups.map((s) => s.items.length));
  for (let i = 0; i < length; i++) {
    for (const source of groups) {
      const listing = source.items[i];
      if (listing) rows.push({ listing, fetchedAt: source.fetchedAt });
    }
  }
  return rows;
}

const amountFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
function SourcePrice({ item, somali }: { item: Listing; somali: boolean }) {
  const amount = item.indicativeFrom;
  if (!amount || !Number.isFinite(amount) || amount <= 0 || !["CNY", "USD"].includes(item.currency)) {
    return <Text style={styles.price}>{somali ? "Qiime sug" : "Price pending"}</Text>;
  }
  return <Text style={styles.price}>
    <Text style={styles.from}>{somali ? "Laga bilaabo " : "From "}</Text>
    {(item.currency === "CNY" ? "¥" : "$") + amountFormat.format(amount)}
  </Text>;
}

const ListingCard = memo(function ListingCard({ listing, fetchedAt, single, priority, setSelected }: ResultRow & {
  single: boolean; priority: boolean; setSelected: Props["setSelected"];
}) {
  const { locale } = useI18n();
  const open = () => setSelected(listing);
  return (
    <View style={[styles.card, single && styles.fullCard]}>
      <TouchableOpacity accessibilityRole="button" activeOpacity={0.78} style={styles.body} onPress={open}>
        <ListingImage item={listing} priority={priority} />
        <Text style={styles.name} numberOfLines={2}>{listing.title}</Text>
        <SourcePrice item={listing} somali={locale === "so"} />
      </TouchableOpacity>
      <ListingPurchase item={listing} fetchedAt={fetchedAt} open={open} />
    </View>
  );
});

function SupplierName({ item }: { item: Listing }) {
  const [show, setShow] = useState(false);
  const so = useI18n().locale === "so";
  const original = item.originalTitle;
  const full = useFullSupplierTitle(original);
  return <View style={{ gap: 4 }}>
    <Text selectable style={styles.title}>{item.title}</Text>
    {!!full && full !== item.title && <Text selectable style={styles.small}>{full}</Text>}
    {!!original && original !== item.title && (
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: show }}
        style={{ minHeight: 44, justifyContent: "center" }} onPress={() => setShow(v => !v)}>
        <Text style={[styles.small, { color: COLORS.primaryDark }]}>
          {show ? (so ? "Qari magaca asalka ah" : "Hide original title") : (so ? "Eeg magaca asalka ah" : "View original title")}
        </Text>
      </TouchableOpacity>
    )}
    {show && !!original && <Text selectable style={styles.small}>{original}</Text>}
  </View>;
}

export function SearchResults({ unified, result, selected, setSelected, onCheck, onBack }: Props) {
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const { width, fontScale } = useWindowDimensions();
  const single = width < 350 || width / fontScale < 320 || fontScale > 1.3;
  const [filter, setFilter] = useState<Selection>("auto");
  const groups = useMemo(() => result.sources.filter((s) => filter === "auto" || filter === s.market), [result.sources, filter]);
  const rows = useMemo(() => interleave(groups), [groups]);
  const renderListing = useCallback(({ item, index }: { item: ResultRow; index: number }) => (
    <ListingCard {...item} single={single} priority={index < 2} setSelected={setSelected} />
  ), [single, setSelected]);

  const note = l("Estimated prices before fees and shipping. ChinaSuuq confirms stock and final prices before purchase.",
    "Qiimaha waa qiyaas. Khidmadaha iyo raristu kuma jiraan. ChinaSuuq ayaa xaqiijinaysa kaydka iyo qiimaha ugu dambeeya.");

  if (selected) {
    const source = result.sources.find((s) => s.market === selected.market);
    const pairs = [
      [l("Product ID", "Lambarka alaabta"), selected.id],
      [l("Supplier", "Iibiyaha"), selected.seller],
      [source?.cached ? l("Cached", "La kaydiyey") : l("Retrieved", "La helay"), source?.fetchedAt ? new Date(source.fetchedAt).toLocaleString() : null],
    ];
    return (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.detail}>
        <View style={styles.line}>
          <MarketLogo market={selected.market} size={24} />
          <Text style={styles.title}>{names[selected.market]}</Text>
        </View>
        <ListingImage item={selected} large />
        <SupplierName key={selected.market + selected.id} item={selected} />
        <SourcePrice item={selected} somali={locale === "so"} />
        <ListingPurchase key={selected.market + selected.id + String(selected.minimum)}
          item={selected} fetchedAt={source?.fetchedAt} check={onCheck} />
        <Text style={styles.note}>{note}</Text>
        {pairs.map(([label, value]) => value != null && value !== "" ? (
          <View style={styles.property} key={String(label)}>
            <Text style={styles.small}>{label}</Text>
            <Text selectable style={styles.value}>{value}</Text>
          </View>
        ) : null)}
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
    <>
    <FlatList
      key={single ? "list" : "grid"}
      data={rows}
      numColumns={single ? 1 : 2}
      keyExtractor={keyForRow}
      initialNumToRender={4}
      maxToRenderPerBatch={3}
      windowSize={5}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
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
                {s.state === "results" ? s.items.length + " " + l(s.items.length === 1 ? "item" : "items", "alaab")
                  : l(...(stateLabels[s.state] ?? stateLabels.unavailable))}
              </Text>
              {s.cached && <Text style={styles.cached}>
                {l("Saved", "La kaydiyey")}{s.fetchedAt && Number.isFinite(Date.parse(s.fetchedAt))
                  ? " · " + new Date(s.fetchedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : ""}
              </Text>}
            </View>
          ))}
        </View>
      }
      ListFooterComponent={rows.length ? <Text style={styles.note}>{note}</Text> : undefined}
      ListEmptyComponent={
        <View style={styles.empty}>
          <Text style={styles.title}>{reason}</Text>
          <GlassPressable style={styles.change} onPress={onBack}>
            <ArrowLeft size={17} color={COLORS.black} />
            <Text style={styles.source}>{unified ? l("Show catalogue", "Eeg liiska") : l("New search", "Raadi mar kale")}</Text>
          </GlassPressable>
        </View>
      }
      renderItem={renderListing}
    />
    <ResultsCart />
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingBottom: 28 },
  header: { gap: 6, marginTop: 2, marginBottom: 10, paddingHorizontal: 2 },
  line: { flexDirection: "row", alignItems: "center", gap: 7 },
  sourceLine: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  source: { flexShrink: 1, color: "#32241A", fontSize: 13, fontFamily: FONTS.semibold },
  small: { flexShrink: 1, color: "#67594E", fontSize: 12, fontFamily: FONTS.medium },
  cached: { marginLeft: "auto", color: "#76543F", fontSize: 12, fontFamily: FONTS.medium },
  title: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 19, letterSpacing: -0.5 },
  note: { fontFamily: FONTS.regular, color: "#65594D", fontSize: 13, lineHeight: 19 },
  columns: { justifyContent: "space-between", marginBottom: 12 },
  card: { width: "48.5%", gap: 4, padding: 8, backgroundColor: COLORS.white, borderWidth: 1, borderColor: "#F1E3D6", borderRadius: 21 },
  fullCard: { width: "100%", marginBottom: 12 },
  body: { gap: 6 },
  art: { width: "100%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 14, overflow: "hidden", backgroundColor: "#FAF5F0" },
  largeArt: { aspectRatio: 1.2, backgroundColor: COLORS.white, borderRadius: 23 },
  unavailableArt: { aspectRatio: 2.8, minHeight: 100, gap: 8, borderWidth: 1, borderColor: COLORS.border },
  badge: { position: "absolute", top: 6, left: 6, flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 6, paddingVertical: 4, borderRadius: 9, backgroundColor: "#FFFFFFEF" },
  badgeName: { fontSize: 11, fontFamily: FONTS.semibold, color: "#433229" },
  name: { marginTop: 2, minHeight: 36, fontSize: 14, lineHeight: 18, fontFamily: FONTS.semibold, color: "#221E19", letterSpacing: -0.2 },
  price: { color: "#AB3C00", fontSize: 17, lineHeight: 21, fontFamily: FONTS.bold, letterSpacing: -0.45 },
  from: { fontSize: 12, fontFamily: FONTS.semibold, letterSpacing: -0.1 },
  detail: { gap: 14, padding: 20, paddingBottom: 40 },
  property: { flexDirection: "row", gap: 12, alignItems: "center", justifyContent: "space-between", borderTopColor: "#F0E0D2", borderTopWidth: 1, paddingTop: 13 },
  value: { textAlign: "right", flex: 1, fontFamily: FONTS.semibold, fontSize: 13, color: "#2B211A" },
  empty: { gap: 14, paddingVertical: 25 },
  change: { minHeight: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
});
