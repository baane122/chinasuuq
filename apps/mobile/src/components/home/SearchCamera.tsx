import { type ReactNode, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Image } from "expo-image";
import { Asset } from "expo-asset";
import * as Picker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { ArrowUpRight, Camera, Images, LockKeyhole, MapPin, ScanLine } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { apiConfigured, availablePhotoMarkets, MARKET_NAMES, type MarketId } from "@/lib/marketApi";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { MarketChoice, MarketLogo, type Selection } from "./SearchMarkets";

type Example = { image: number; name: [string, string] };
const demo = require("../../../assets/hargeisa/lens-demo.webp");
const handbag: Example = { image: require("../../../assets/hargeisa/handbag.webp"), name: ["Handbag", "Boorso gacmeed"] };
const examples: Example[] = [
  { image: require("../../../assets/hargeisa/backpack.webp"), name: ["Backpack", "Boorso dhabarka"] },
  { image: require("../../../assets/hargeisa/earbuds.webp"), name: ["Earbuds", "Sameecado"] },
  { image: require("../../../assets/hargeisa/sneakers.webp"), name: ["Sneakers", "Kabo"] },
  { image: require("../../../assets/hargeisa/drill.webp"), name: ["Drill", "Dalooliye"] },
];

// Decode with a bound on native memory and re-encode only the image pixels.
// The 1 MiB API limit applies to binary bytes, excluding base64 padding.
async function jpeg(uri: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri, { maxWidth: 1280, maxHeight: 1280 });
  try {
    const image = await context.renderAsync();
    try {
      for (const compress of [0.83, 0.65, 0.45]) {
        const { base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
        if (!base64 || !base64.startsWith("/9j/")) continue;
        const size = base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
        if (size >= 32 && size <= 1048576) return "data:image/jpeg;base64," + base64;
      }
      throw new Error("Image too large");
    } finally { image.release(); }
  } finally { context.release(); }
}

function Frame() {
  const reduced = usePrefersReduceMotion();
  const [height, setHeight] = useState(0);
  const scan = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced || !height) { scan.setValue(0); return; }
    const sweep = Animated.loop(Animated.timing(scan, {
      toValue: 1, duration: 2300, easing: Easing.inOut(Easing.quad), useNativeDriver: true, isInteraction: false,
    }), { iterations: 3 });
    sweep.start();
    return () => sweep.stop();
  }, [scan, reduced, height]);
  return (
    <View pointerEvents="none" style={styles.frame} onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
      <View style={[styles.corner, styles.tl]} /><View style={[styles.corner, styles.tr]} />
      <View style={[styles.corner, styles.bl]} /><View style={[styles.corner, styles.br]} />
      <Animated.View style={[styles.sweep, {
        transform: [{ translateY: scan.interpolate({ inputRange: [0, 1], outputRange: [height * 0.04, height * 0.96] }) }],
        opacity: scan.interpolate({ inputRange: [0, 0.16, 0.56, 0.8, 1], outputRange: [0, 1, 1, 0, 0] }),
      }]} />
    </View>
  );
}

export type PhotoRequest = { photo: string; market: Selection; consent: true };

export function photoSearchError(status: string, l: (en: string, so: string) => string) {
  switch (status) {
    case "staff_session": return l("Sign in to ChinaSuuq again to search by photo.", "Mar kale gal ChinaSuuq si aad sawir ugu raadiso.");
    case "permission_denied": return l("Photo search requires Manage Roles permission.", "Raadinta sawirku waxay u baahan tahay oggolaanshaha Manage Roles.");
    case "wait": return l("The free search limit has been reached. Try again later.", "Xadkii raadinta bilaashka ah waa la gaaray. Mar kale isku day.");
    case "busy": return l("Wait 8 seconds before trying again.", "Sug 8 ilbiriqsi ka hor intaadan mar kale isku dayin.");
    case "invalid_photo": return l("Choose a smaller or clearer product photo.", "Dooro sawir badeecad oo ka yar ama ka cad.");
    case "unverified_result": return l("We couldn’t verify the matches. Try a clearer product photo.", "Ma xaqiijin karno natiijooyinka. Isku day sawir ka cad.");
    case "service_unavailable": return l("Photo search is temporarily unavailable. Try a keyword instead.", "Raadinta sawirku hadda ma shaqaynayso. Isku day magaca alaabta.");
    default: return l("Couldn’t reach photo search. Check your connection and try again.", "Raadinta sawirka lama xiriiri karo. Hubi internetka oo mar kale isku day.");
  }
}

type Props = {
  city: string;
  market: Selection;
  setMarket: (id: Selection) => void;
  staffMarkets?: (signal: AbortSignal) => Promise<MarketId[]>;
  login?: ReactNode;
  onSearch: (request: PhotoRequest) => void;
  onKeyword: (keyword: string) => void;
  onDraft: (item: string) => void;
};

export function SearchCamera({ city, market, setMarket, staffMarkets, login, onSearch, onKeyword, onDraft }: Props) {
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const [review, setReview] = useState<{ jpeg?: string; example?: Example } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<MarketId[] | null>(null);
  const [checkError, setCheckError] = useState("");
  const [retry, setRetry] = useState(0);
  const canCheck = apiConfigured || !!staffMarkets;
  useEffect(() => {
    if (!review?.jpeg || !canCheck) return;
    const controller = new AbortController();
    const { signal } = controller;
    // The availability request accepts no photo or URI. Only the marked share
    // button below can pass the reviewed pixels to a search.
    const check = staffMarkets ? staffMarkets(signal) : availablePhotoMarkets();
    void check.then(markets => {
      if (!signal.aborted) setLive(markets);
    }).catch(error => {
      if (signal.aborted) return;
      setCheckError(error instanceof Error ? error.message : "offline");
      setLive([]);
    });
    return () => controller.abort();
  }, [review, retry, staffMarkets, canCheck]);
  const pending = useRef(0);
  const picking = useRef(false);
  useEffect(() => () => { pending.current++; }, []);

  async function choose(source: "camera" | "photos" | Example) {
    if (picking.current) return;
    picking.current = true;
    const ticket = ++pending.current;
    setMessage("");
    try {
      if (typeof source !== "string") {
        if (!canCheck) {
          setReview({ example: source });
          return;
        }
        setBusy(true);
        const asset = await Asset.fromModule(source.image).downloadAsync();
        const data = await jpeg(asset.localUri || asset.uri);
        if (pending.current === ticket) setReview({ jpeg: data, example: source });
        return;
      }
      if (source === "camera" && Platform.OS !== "web") {
        const permission = await Picker.requestCameraPermissionsAsync();
        if (pending.current !== ticket) return;
        if (!permission.granted) {
          setMessage(l("Allow camera access in Settings or choose a photo.", "Kaamirada ka oggolow dejinta ama dooro sawir."));
          return;
        }
      }
      const options: Picker.ImagePickerOptions = { mediaTypes: ["images"], exif: false, quality: 1 };
      const result = source === "camera"
        ? await Picker.launchCameraAsync(options)
        : await Picker.launchImageLibraryAsync(options);
      if (pending.current !== ticket || result.canceled) return;
      const photo = result.assets[0];
      if ((photo.fileSize ?? 0) > 10 * 1024 * 1024) {
        setMessage(l("Choose an image up to 10 MB.", "Dooro sawir aan ka weynayn 10 MB."));
        return;
      }
      setBusy(true);
      const data = await jpeg(photo.uri);
      if (pending.current === ticket) setReview({ jpeg: data });
    } catch {
      if (pending.current === ticket) setMessage(l("Couldn’t open that photo. Try another.", "Sawirka lama furi karo. Isku day mid kale."));
    } finally {
      picking.current = false;
      if (pending.current === ticket) setBusy(false);
    }
  }

  if (review) {
    const data = review.jpeg;
    const example = review.example;
    const allowed = !!live?.length && (market === "auto" ? !staffMarkets : live.includes(market));
    const recipients = market === "auto" ? live?.map(id => MARKET_NAMES[id]).join(", ") : MARKET_NAMES[market];
    return (
      <View style={styles.review}>
        <Image source={data ? { uri: data } : example?.image} style={styles.preview} contentFit="contain" cachePolicy="none" />
        <Text style={styles.reviewTitle}>
          {example ? l("Example", "Tusaale") + " · " + l(...example.name) : l("Review your photo", "Hubi sawirkaaga")}
        </Text>
        {canCheck && data && live === null ? (
          <View style={styles.note}>
            <ActivityIndicator />
            <Text style={styles.info}>{l("Checking markets. Your photo is still on this device.", "Suuqyada ayaa la hubinayaa. Sawirkaagu weli qalabkan ayuu ku jiraa.")}</Text>
          </View>
        ) : canCheck && data && live && live.length > 0 ? (
          <>
            {staffMarkets ? (
              <>
                <Text style={styles.info}>{l("Choose one market · Uses free credits", "Dooro hal suuq · Dhibcaha bilaashka ah")}</Text>
                <View style={styles.photoMarkets}>
                  {live.map(id => (
                    <GlassPressable key={id} accessibilityRole="radio" accessibilityLabel={MARKET_NAMES[id]} accessibilityState={{ checked: market === id }}
                      tone={market === id ? "peach" : "clear"} style={[styles.photoMarket, market === id && styles.selectedMarket]}
                      onPress={() => setMarket(id)}>
                      <MarketLogo market={id} size={21} />
                      <Text style={styles.small}>{MARKET_NAMES[id]}</Text>
                    </GlassPressable>
                  ))}
                </View>
              </>
            ) : <MarketChoice value={market} onChange={setMarket} available={live} />}
            <Text style={styles.info}>
              {allowed ? l(
                "Share a temporary photo link with Apify and search providers for " + recipients + ". They may retain copies. Avoid faces and private details.",
                "Apify iyo adeegyada raadinta ee " + recipients + " waxay heli doonaan xiriir sawir oo ku meel gaar ah. Nuqul ayay kaydin karaan. Ka saar wejiyada iyo xogta gaarka ah."
              ) : staffMarkets ? l("Your photo stays on this device until you tap Share.", "Sawirku qalabkan ayuu ku ekaanayaa ilaa aad doorato in aad wadaagto.")
                : l("This market is unavailable. Select another market above.", "Suuqan hadda lama heli karo. Dooro suuq kale.")}
            </Text>
            <GlassPressable tone="primary" style={styles.action} disabled={!allowed}
              onPress={() => { if (allowed) onSearch({ photo: data, market, consent: true }); }}>
              <ScanLine size={19} color={COLORS.black} />
              <Text style={styles.dark}>{staffMarkets && allowed
                ? l("Share photo & search ", "La wadaag oo ka raadi ") + recipients
                : l("Share photo & search", "La wadaag oo raadi")}</Text>
            </GlassPressable>
          </>
        ) : (
          <>
            <Text style={styles.info}>
              {staffMarkets ? photoSearchError(checkError || "service_unavailable", l)
                : !apiConfigured ? l("Live photo search requires staff access. Your photo stays on this device.",
                  "Raadinta sawirka waxaa isticmaali kara shaqaalaha. Sawirku qalabkan ayuu ku ekaanayaa.")
                : example
                ? l("Demo only. Look for this example by name in the ChinaSuuq catalogue.", "Tijaabo keliya. Magaca tusaalahan ka raadi liiska ChinaSuuq.")
                : l("Photo search is offline. Your photo stays on this device.", "Sawir ku raadintu way xiran tahay. Sawirku qalabkan ayuu ku ekaanayaa.")}
            </Text>
            {login}
            {canCheck && !!data && <GlassPressable style={styles.action} onPress={() => { setLive(null); setCheckError(""); setRetry(v => v + 1); }}>
              <Text style={styles.dark}>{l("Check markets again", "Mar kale hubi suuqyada")}</Text>
            </GlassPressable>}
            <GlassPressable tone="primary" style={styles.action} onPress={() => onKeyword(example?.name[0] ?? "")}>
              <Text style={styles.dark}>{l("Search the catalogue", "Ka raadi liiska")}</Text>
            </GlassPressable>
            <GlassPressable style={styles.action} onPress={() => onDraft(example ? l(...example.name) : l("I can provide a product photo separately.", "Sawirka badeecadda gooni ayaan u bixin karaa."))}>
              <Text style={styles.dark}>{l("Draft a request", "Qor codsi")}</Text>
            </GlassPressable>
          </>
        )}
        <GlassPressable tone="peach" onPress={() => { setLive(null); setCheckError(""); setReview(null); }} style={styles.change}>
          <Images size={18} color={COLORS.primaryDark} />
          <Text style={styles.dark}>{l("Change photo", "Beddel sawirka")}</Text>
        </GlassPressable>
      </View>
    );
  }

  return (
    <View>
      {login}
      <TouchableOpacity
        style={styles.stage} accessibilityRole="button" activeOpacity={0.87}
        disabled={busy} onPress={() => choose(handbag)}
      >
        <Image source={demo} contentFit="cover" style={StyleSheet.absoluteFill} />
        <Frame />
        <View style={styles.tryButton}>
          <GlassFace radius={25} />
          <Text style={styles.tryText}>{l("Try this photo", "Tijaabi sawirkan")}</Text>
          <ArrowUpRight size={16} color="#E55B05" />
        </View>
      </TouchableOpacity>
      <View style={styles.pair}>
        <GlassPressable tone="primary" style={[styles.action, styles.flex]} disabled={busy} onPress={() => choose("camera")}>
          <Camera size={20} color={COLORS.black} />
          <Text style={styles.dark}>{l("Camera", "Kaamiro")}</Text>
        </GlassPressable>
        <GlassPressable style={[styles.action, styles.flex]} disabled={busy} onPress={() => choose("photos")}>
          <Images size={20} color="#F76003" />
          <Text style={styles.dark}>{l("Photos", "Sawirro")}</Text>
        </GlassPressable>
      </View>
      {busy ? <ActivityIndicator style={styles.hint} color={COLORS.primary} /> : (
        <Text accessibilityLiveRegion="polite" style={[styles.small, styles.hint, !!message && styles.error]}>
          {message || "JPEG, PNG, WebP · 10 MB"}
        </Text>
      )}
      <View style={styles.exampleTitle}>
        <Text style={styles.title}>{l("Try an example", "Tijaabi sawir")}</Text>
        <View style={styles.rule} />
      </View>
      <View style={styles.examples}>
        {examples.map((item) => (
          <GlassPressable
            accessibilityLabel={l(...item.name)}
            key={item.name[0]} disabled={busy} style={styles.example} onPress={() => choose(item)}
          >
            <Image style={styles.exampleImage} contentFit="cover" source={item.image} />
            <View style={styles.sampleIcon}>
              <GlassFace radius={9} />
              <ScanLine size={14} color={COLORS.primaryDark} />
            </View>
          </GlassPressable>
        ))}
      </View>
      <View style={styles.privacy}>
        <GlassFace radius={18} />
        <View style={styles.note}>
          <LockKeyhole size={14} color="#E96107" />
          <Text style={styles.small}>{canCheck
            ? l("Review before sharing any photo.", "Hubi sawirka ka hor intaadan wadaagin.")
            : l("Photos stay on this device.", "Sawirradu qalabkan ayay ku ekaanayaan.")}</Text>
        </View>
        <View style={styles.note}>
          <MapPin size={14} color="#E96107" />
          <Text style={styles.small}>{city} · {canCheck
            ? l("Confirm prices with ChinaSuuq", "Qiimaha ka hubi ChinaSuuq")
            : l("Photo demo · No live prices", "Sawir tijaabo ah · Qiime toos ah ma jiro")}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    width: "100%", aspectRatio: 1.31, backgroundColor: "#FFE7CF", borderRadius: 27, overflow: "hidden",
    alignItems: "center", justifyContent: "flex-end", paddingBottom: "3%",
  },
  frame: { position: "absolute", left: "20%", right: "20%", top: "7%", bottom: "17%" },
  corner: { position: "absolute", width: 24, height: 24, borderColor: "#FF710F" },
  tl: { left: 0, top: 0, borderTopLeftRadius: 12, borderTopWidth: 3, borderLeftWidth: 3 },
  tr: { right: 0, top: 0, borderTopRightRadius: 12, borderTopWidth: 3, borderRightWidth: 3 },
  bl: { left: 0, bottom: 0, borderBottomLeftRadius: 12, borderBottomWidth: 3, borderLeftWidth: 3 },
  br: { right: 0, bottom: 0, borderBottomRightRadius: 12, borderBottomWidth: 3, borderRightWidth: 3 },
  sweep: { position: "absolute", top: 0, left: "1%", right: "1%", height: 2, backgroundColor: "#FFF2DA", shadowColor: "#FF7B06", shadowRadius: 6, shadowOpacity: 0.94, shadowOffset: { width: 0, height: 0 } },
  tryButton: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "#FFFFFFDC", paddingHorizontal: 15, minHeight: 40, borderRadius: 25, shadowColor: "#6D2603", shadowOffset: { width: 0, height: 3 }, shadowRadius: 6, shadowOpacity: 0.15, elevation: 3 },
  tryText: { fontSize: 13, color: "#221D18", fontFamily: FONTS.bold },
  pair: { flexDirection: "row", gap: 9, marginTop: 13 },
  flex: { flex: 1 },
  action: {
    flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 9, minHeight: 54,
    paddingVertical: 10, paddingHorizontal: 12, borderRadius: 27,
  },
  dark: { flexShrink: 1, textAlign: "center", fontSize: 15, color: COLORS.black, fontFamily: FONTS.bold },
  hint: { marginTop: 9 },
  error: { color: "#A83412" },
  exampleTitle: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 19, marginBottom: 12 },
  title: { color: "#201B15", fontFamily: FONTS.bold, fontSize: 17, letterSpacing: -0.55 },
  rule: { flex: 1, height: 1, backgroundColor: "#F0E0D1" },
  examples: { flexDirection: "row", gap: 9 },
  example: { flex: 1, aspectRatio: 1, borderRadius: 19, padding: 3 },
  exampleImage: { width: "100%", height: "100%", borderRadius: 16, backgroundColor: COLORS.gray100 },
  sampleIcon: { position: "absolute", right: 6, bottom: 6, borderRadius: 9, backgroundColor: "#FFFFFFE6", padding: 5 },
  privacy: { marginTop: 18, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.primaryBg, padding: 14, borderRadius: 18, gap: 8 },
  note: { flexDirection: "row", alignItems: "center", gap: 8 },
  small: { flexShrink: 1, textAlign: "center", fontSize: 12, lineHeight: 19, color: "#6F6156", fontFamily: FONTS.regular },
  review: { gap: 14 },
  photoMarkets: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  photoMarket: { flexGrow: 1, flexBasis: 84, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 4,
    borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, padding: 6 },
  selectedMarket: { borderColor: COLORS.primary },
  preview: { width: "100%", aspectRatio: 1.25, borderRadius: 23, overflow: "hidden", backgroundColor: "#FFEDDC" },
  reviewTitle: { textAlign: "center", fontFamily: FONTS.bold, fontSize: 21, color: COLORS.black, letterSpacing: -0.6 },
  info: { textAlign: "center", color: "#62574E", fontSize: 13, fontFamily: FONTS.medium, lineHeight: 20 },
  change: { alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 24, paddingHorizontal: 20, alignSelf: "center", gap: 7, flexDirection: "row" },
});
