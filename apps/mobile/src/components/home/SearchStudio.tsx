import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ArrowLeft, ArrowRight, FileText, Link2, ScanLine, Search, X } from "lucide-react-native";
import { apiConfigured, searchMarkets, type Listing, type SearchResult } from "@/lib/marketApi";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { SearchCamera } from "./SearchCamera";
import { SearchResults } from "./SearchResults";
import { MarketChoice, MarketLogo, markets, names, type Selection } from "./SearchMarkets";

type Mode = "image" | "link" | "keyword";
type Props = {
  initialMode: Mode;
  activeMarket: Selection;
  setMarket: (value: Selection) => void;
  query: string;
  setQuery: (next: string) => void;
  onExample: (next: string) => void;
  sortButton: ReactNode;
  children: ReactNode;
};

export const looksLikeLink = (s: string) =>
  /(?:[a-z][\w+.-]*:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\/|^(?:data|file|javascript):)/i.test(s);

export function SearchStudio(props: Props) {
  const user = useAuthStore((state) => state.user);
  // Drop any unsaved editor state if the account changes while search is open.
  return <Studio key={user?.id ?? "guest"} {...props} account={user?.id} destination={user?.city} />;
}

function Studio({
  initialMode, activeMarket: market, setMarket, query, setQuery, onExample, sortButton, children, account, destination,
}: Props & { account?: string; destination?: string }) {
  const router = useRouter();
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const city = destination || l("Somalia", "Soomaaliya");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [link, setLink] = useState(looksLikeLink(query) ? query : "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const small = useWindowDimensions().width < 360;
  const key = "chinasuuq.quote.v1." + (account || "guest");
  const text = (mode === "link" ? link : query).trim();
  const isLink = mode === "link" || (mode === "keyword" && looksLikeLink(text));

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key).then((value) => {
      if (active && value) setSaved(value);
    }).catch(() => {});
    return () => { active = false; request.current?.abort(); request.current = null; };
  }, [key]);

  function editDraft(item: string) {
    Keyboard.dismiss();
    setNotice("");
    setDraft(l("Salaan ChinaSuuq! Please confirm availability, price and shipping to ",
      "Salaan ChinaSuuq! Fadlan ii xaqiiji helitaanka, qiimaha iyo gaarsiinta ") + city + ".\n\n"
      + item.slice(0, 2200) + "\n\n" + l("Quantity", "Tirada") + " ");
  }
  async function storeDraft(value: string) {
    try {
      if (value) await AsyncStorage.setItem(key, value);
      else await AsyncStorage.removeItem(key);
      setSaved(value);
      setNotice(l("Saved on this device. Nothing was sent.", "Qalabkan ayaa lagu kaydiyey. Waxba lama dirin."));
      if (!value) setDraft(null);
    } catch {
      setNotice(l("Couldn’t save locally. Select the text to copy it.", "Kaydinta way fashilantay. Dooro qoraalka oo koobi garee."));
    }
  }

  const back = useCallback(() => {
    if (draft !== null) setDraft(null);
    else if (selected) setSelected(null);
    else if (result) setResult(null);
    else if (busy) {
      request.current?.abort();
      request.current = null;
      setBusy(false);
    } else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, [busy, draft, selected, result, router]);

  useFocusEffect(useCallback(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (draft === null && !busy && !result) return false;
      back();
      return true;
    });
    return () => handler.remove();
  }, [back, draft, busy, result]));

  function tab(next: Mode) {
    Keyboard.dismiss();
    setMessage("");
    if (next === "link" && looksLikeLink(query)) setLink(query);
    setMode(next);
  }

  // No effect or text change runs a supplier search. Photo data reaches this
  // branch only from the review screen's explicit sharing action.
  async function run(photo?: string) {
    Keyboard.dismiss();
    if (!apiConfigured || request.current) return;
    if (!photo && (!text || text.length > (isLink ? 2048 : 160) || (isLink && !looksLikeLink(text)))) {
      setMessage(isLink ? l("Paste a direct product link.", "Geli linkiga badeecadda oo dhan.")
        : l("Use a name up to 160 characters.", "Geli magac aan ka badnayn 160 xaraf."));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      const data = await searchMarkets(
        photo ? { photo, market, consent: true } : { text, market: isLink ? "auto" : market },
        controller.signal
      );
      if (request.current === controller) setResult(data);
    } catch (error) {
      if (request.current !== controller) return;
      const status = error instanceof Error ? error.message : "";
      setMessage(status === "wait" ? l("Search limit reached. Try again later.", "Xadkii raadinta waa la gaaray. Mar kale isku day.")
        : status === "invalid_search" && isLink ? l("Use a direct item link with a product ID.", "Geli link ay ku jirto lambarka alaabta.")
        : l("Couldn’t complete the search. Try again.", "Raadintu way fashilantay. Mar kale isku day."));
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  const linkMode = mode === "link";
  const nested = draft !== null || !!result || busy;
  const heading = draft !== null ? l("Quote draft", "Codsi qiime")
    : selected ? l("Product details", "Faahfaahinta")
    : result ? l("Market results", "Natiijooyinka")
    : busy ? l("Searching", "Raadin")
    : mode === "image" ? l("Find by image", "Sawir ku raadi") : l("Find a product", "Raadi badeeco");
  const labels: [Mode, typeof Search, string][] = [
    ["image", ScanLine, l("Image", "Sawir")],
    ["link", Link2, l("Paste link", "Geli link")],
    ["keyword", Search, l("Keyword", "Erey")],
  ];

  const field = (
    <View style={styles.entry}>
      {isLink ? <Link2 size={19} color="#995120" /> : <Search size={19} color="#995120" />}
      <TextInput
        style={styles.input}
        accessibilityLabel={isLink ? l("Product link", "Linkiga alaabta") : l("Keyword", "Erey")}
        value={linkMode ? link : query}
        onChangeText={(v) => { setMessage(""); (linkMode ? setLink : setQuery)(v); }}
        placeholder={linkMode ? "https://…" : l("Search or paste a link", "Raadi ama geli link")}
        placeholderTextColor="#827469"
        onSubmitEditing={() => { if (apiConfigured) void run(); }}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      {text.length > 0 && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={l("Clear", "Nadiifi")} style={styles.clear}
          onPress={() => { setMessage(""); (linkMode ? setLink : setQuery)(""); }}>
          <X size={17} color="#655247" />
        </TouchableOpacity>
      )}
    </View>
  );
  const submit = apiConfigured ? (
    <TouchableOpacity accessibilityRole="button" activeOpacity={0.85} style={styles.submit} onPress={() => run()}>
      <Text style={styles.white}>{isLink ? l("Check product link", "Hubi linkiga") : l("Search markets", "Ka raadi suuqyada")}</Text>
      <ArrowRight size={19} color="white" />
    </TouchableOpacity>
  ) : null;
  const warning = message ? <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null;
  const offline = !apiConfigured && (
    <Text style={styles.offline}>{l("Market search is offline. Browse the ChinaSuuq catalogue or draft a request.",
      "Raadinta suuqyadu way xiran tahay. Ka raadi liiska ChinaSuuq ama qor codsi.")}</Text>
  );
  const draftAction = (
    <TouchableOpacity accessibilityRole="button" style={styles.textAction} onPress={() => editDraft(text)}>
      <FileText size={16} color="#AA4202" />
      <Text style={styles.textActionLabel}>{l("Draft a request", "Qor codsi")}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={styles.page}>
      <LinearGradient colors={["#FFF3E3", "#FFFBF7", "#FFFFFF"]} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.header}>
          {nested && <TouchableOpacity accessibilityRole="button" accessibilityLabel={l("Back", "Noqo")} onPress={back} style={styles.icon}>
            <ArrowLeft size={20} color={COLORS.black} />
          </TouchableOpacity>}
          <Text accessibilityRole="header" style={[styles.heading, small && styles.smHeading]}>{heading}</Text>
          {!!saved && draft === null && !busy && (
            <TouchableOpacity
              accessibilityRole="button" accessibilityLabel={l("Saved quote draft", "Codsiga kaydsan")}
              onPress={() => { setNotice(""); setDraft(saved); }} style={styles.icon}
            >
              <FileText size={19} color="#AE4608" />
            </TouchableOpacity>
          )}
          {!nested && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={l("Close", "Xir")} onPress={back} style={styles.icon}>
              <X size={21} color={COLORS.black} />
            </TouchableOpacity>
          )}
        </View>

        {draft !== null ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            <Text style={styles.note}>{l("Edit the quantity and details. Only the text is saved on this device.",
              "Wax ka beddel tirada iyo faahfaahinta. Qoraalka keliya ayaa ku kaydsamaya qalabkan.")}</Text>
            <TextInput
              accessibilityLabel={l("Quote draft", "Codsi qiime")}
              multiline maxLength={3000} textAlignVertical="top" value={draft}
              onChangeText={(v) => { setDraft(v); setNotice(""); }} style={styles.editor}
            />
            <TouchableOpacity accessibilityRole="button" disabled={!draft.trim()} style={styles.submit} onPress={() => storeDraft(draft.trim())}>
              <Text style={styles.white}>{saved ? l("Replace saved draft", "Beddel codsiga kaydsan") : l("Save draft", "Kaydi codsiga")}</Text>
            </TouchableOpacity>
            {!!notice && <Text accessibilityLiveRegion="polite" style={styles.note}>{notice}</Text>}
            {!!saved && saved === draft.trim() && (
              <TouchableOpacity accessibilityRole="button" style={styles.textAction} onPress={() => storeDraft("")}>
                <Text style={styles.textActionLabel}>{l("Remove saved draft", "Tirtir codsiga kaydsan")}</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        ) : busy ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#FF670B" />
            <Text style={styles.note}>{l("Checking marketplaces…", "Suuqyada ayaa la hubinayaa…")}</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.textAction} onPress={back}>
              <Text style={styles.textActionLabel}>{l("Cancel", "Jooji")}</Text>
            </TouchableOpacity>
          </View>
        ) : result ? (
          <SearchResults
            result={result} selected={selected} setSelected={setSelected} onBack={back}
            onDraft={(item) => editDraft(item
              ? [names[item.market] + " · #" + item.id, item.title, item.url].filter(Boolean).join("\n")
              : result.kind === "photo" ? l("I can provide a photo separately.", "Sawirka gooni ayaan u bixin karaa.") : text)}
          />
        ) : (
          <>
            <View style={styles.tabs}>
              {labels.map(([id, Icon, label]) => (
                <TouchableOpacity key={id} accessibilityRole="tab" accessibilityState={{ selected: id === mode }}
                  style={[styles.tab, small && styles.smTab, mode === id && styles.active]} onPress={() => tab(id)}>
                  <Icon size={small ? 14 : 17} color={id === mode ? "#FE6304" : "#654F3C"} />
                  <Text style={[styles.tabLabel, small && styles.smLabel, mode === id && styles.ink]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {mode === "image" ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
                {warning}
                <SearchCamera
                  city={city} market={market} setMarket={setMarket}
                  onSearch={(data) => run(data)}
                  onKeyword={(v) => { onExample(v); tab("keyword"); }}
                  onDraft={editDraft}
                />
              </ScrollView>
            ) : linkMode ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
                <View style={styles.linkIcon}><Link2 color="#F9680A" size={39} strokeWidth={2.5} /></View>
                <Text style={styles.title}>{l("Have a product link?", "Ma haysaa link?")}</Text>
                <Text style={styles.note}>{l("Paste a direct listing link with a product ID.", "Geli linkiga ay ku jirto lambarka alaabta.")}</Text>
                {field}
                {warning}
                {submit}
                {offline}
                {draftAction}
                <View style={styles.brands}>
                  {markets.map((id) => (
                    <View key={id} style={styles.brand}>
                      <MarketLogo market={id} size={42} />
                      <Text style={styles.brandLabel} adjustsFontSizeToFit numberOfLines={1}>{names[id]}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : (
              <>
                <View style={styles.queryBar}>{field}{sortButton}</View>
                <View style={styles.remoteControls}>
                  {apiConfigured && !isLink && <MarketChoice value={market} onChange={setMarket} />}
                  {warning}
                  {submit}
                  {offline}
                  {(isLink || !!message || (!apiConfigured && !!text)) && draftAction}
                </View>
                {children}
              </>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#FFF4E7" },
  wrap: { flex: 1, width: "100%", maxWidth: 640, alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 20, marginTop: 16, marginBottom: 12 },
  heading: { flex: 1, fontFamily: FONTS.bold, fontSize: 25, letterSpacing: -1.1, color: "#211C17" },
  smHeading: { fontSize: 22 },
  icon: { minHeight: 41, width: 41, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.white, borderRadius: 24, borderWidth: 1, borderColor: "#F3E4D6" },
  tabs: { flexDirection: "row", gap: 4, borderRadius: 30, backgroundColor: "#F7E7D5", padding: 4, marginHorizontal: 20, marginBottom: 18 },
  tab: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", minHeight: 40, gap: 7, borderRadius: 24 },
  smTab: { gap: 3 },
  active: { backgroundColor: COLORS.white, elevation: 2, shadowColor: "#844B1B", shadowOpacity: 0.13, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  tabLabel: { fontSize: 13, letterSpacing: -0.25, fontFamily: FONTS.bold, color: "#64513E" },
  smLabel: { fontSize: 12 },
  ink: { color: "#201A15" },
  section: { paddingHorizontal: 20, paddingBottom: 32, gap: 14 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: 15 },
  linkIcon: { alignSelf: "center", width: 80, height: 80, marginVertical: 9, backgroundColor: "#FFE9D2", borderRadius: 42, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 23, fontFamily: FONTS.bold, letterSpacing: -0.9, color: COLORS.black, textAlign: "center" },
  note: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: "#69594B", textAlign: "center" },
  offline: { fontFamily: FONTS.regular, fontSize: 12.5, lineHeight: 18, color: "#6D5948" },
  error: { color: "#A43304", fontFamily: FONTS.medium, fontSize: 13, lineHeight: 19 },
  entry: { flexGrow: 1, flexShrink: 1, flexBasis: "auto", minWidth: 0, borderColor: "#EEDAC8", backgroundColor: COLORS.white, borderRadius: 18, borderWidth: 1, flexDirection: "row", alignItems: "center", paddingHorizontal: 13, minHeight: 51, gap: 9 },
  input: { flex: 1, minWidth: 0, color: "#201B15", fontFamily: FONTS.regular, fontSize: 15, minHeight: 47, padding: 0 },
  clear: { width: 32, height: 36, alignItems: "center", justifyContent: "center" },
  editor: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: "#E7D8CA", borderRadius: 18, minHeight: 205, padding: 16, color: COLORS.black, fontSize: 15, fontFamily: FONTS.regular },
  submit: { borderRadius: 29, minHeight: 49, gap: 9, alignItems: "center", justifyContent: "center", flexDirection: "row", backgroundColor: "#FF690A" },
  white: { color: COLORS.white, fontFamily: FONTS.bold, fontSize: 15 },
  textAction: { minHeight: 41, gap: 6, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  textActionLabel: { fontSize: 14, color: "#A4430A", fontFamily: FONTS.bold },
  brands: { flexDirection: "row", gap: 5, marginTop: 14 },
  brand: { flex: 1, alignItems: "center", gap: 7 },
  brandLabel: { fontSize: 11, fontFamily: FONTS.bold, color: COLORS.black },
  queryBar: { marginHorizontal: 17, flexDirection: "row", alignItems: "center", gap: 9 },
  remoteControls: { marginHorizontal: 17, gap: 7, marginTop: 8, marginBottom: 13 },
});
