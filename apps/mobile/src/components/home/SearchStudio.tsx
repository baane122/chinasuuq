import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ArrowLeft, ArrowRight, Camera, FileText, Link2, Search, X } from "lucide-react-native";
import Constants from "expo-constants";
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY, withDeadline } from "@/lib/supabase";
import {
  apiConfigured, availableStaffPhotoMarkets, searchMarkets, searchStaffMarket, searchStaffPhoto,
  type Listing, type SearchResult,
} from "@/lib/marketApi";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { SearchCamera, photoSearchError, type PhotoRequest } from "./SearchCamera";
import { SearchResults } from "./SearchResults";
import { MarketChoice, names, type Selection } from "./SearchMarkets";

type Mode = "image" | "link" | "keyword";
type Props = {
  initialMode: Mode;
  activeMarket: Selection;
  setMarket: (value: Selection) => void;
  query: string;
  setQuery: (next: string) => void;
  onExample: (next: string) => void;
  focusOnOpen: boolean;
  children: (controls: ReactNode) => ReactNode;
};

export const looksLikeLink = (s: string) =>
  /(?:[a-z][\w+.-]*:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\/|^(?:data|file|javascript):)/i.test(s);

export function SearchStudio(props: Props) {
  const user = useAuthStore((state) => state.user);
  const staff = useAuthStore((state) => state.isStaff);
  // Clear results, drafts and in-flight work when the account or access changes.
  const preview = !apiConfigured && !!user?.id && staff;
  return <Studio key={[user?.id ?? "guest", user?.role, preview].join(":")} {...props} preview={preview} account={user?.id} destination={user?.city} />;
}

function Studio({
  initialMode, activeMarket: market, setMarket, query, setQuery, onExample, focusOnOpen, children, account, destination, preview,
}: Props & { account?: string; destination?: string; preview: boolean }) {
  const router = useRouter();
  const { locale } = useI18n();
  const l = (en: string, so: string) => locale === "so" ? so : en;
  const city = destination || l("Somalia", "Soomaaliya");
  const [camera, setCamera] = useState(initialMode === "image");
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [selected, setSelected] = useState<Listing | null>(null);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const draftVersion = useRef(0);
  const small = useWindowDimensions().width < 360;
  const key = "chinasuuq.quote.v1." + (account || "guest");
  const text = query.trim();
  const isLink = looksLikeLink(text);
  const staffMarket = preview && market !== "auto" && market !== "yiwugo" ? market : null;
  const canSearch = apiConfigured || (preview && (isLink || !!staffMarket));
  const showLogin = !apiConfigured && !account && Constants.executionEnvironment === "storeClient";

  const staffCredentials = useCallback(async (signal: AbortSignal) => {
    if (!preview || !account || signal.aborted) throw new Error("staff_session");
    const { data: { session } } = await withDeadline(supabase.auth.getSession());
    if (signal.aborted || !session || session.user.id !== account) throw new Error("staff_session");
    return { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, accessToken: session.access_token };
  }, [account, preview]);
  const checkStaffPhotos = useCallback(async (signal: AbortSignal) =>
    availableStaffPhotoMarkets(await staffCredentials(signal), signal), [staffCredentials]);

  // Focus once on an intentional text search. Returning from an item, draft,
  // or the photo picker must not reopen the keyboard over the catalogue.
  useEffect(() => {
    if (focusOnOpen) input.current?.focus();
  }, [focusOnOpen]);

  useEffect(() => {
    // A slow storage read must not resurrect a removed or superseded draft.
    const version = ++draftVersion.current;
    AsyncStorage.getItem(key).then((value) => {
      if (draftVersion.current === version) setSaved(value ?? "");
    }).catch(() => {});
    return () => {
      draftVersion.current++;
      request.current?.abort();
      request.current = null;
    };
  }, [key]);

  function editDraft(item: string) {
    Keyboard.dismiss();
    setNotice("");
    setDraft(l("Salaan ChinaSuuq! Please confirm availability, price and shipping to ",
      "Salaan ChinaSuuq! Fadlan ii xaqiiji helitaanka, qiimaha iyo gaarsiinta ") + city + ".\n\n"
      + item.slice(0, 2200) + "\n\n" + l("Quantity", "Tirada") + " ");
  }
  async function storeDraft(value: string) {
    const version = ++draftVersion.current;
    try {
      if (value) await AsyncStorage.setItem(key, value);
      else await AsyncStorage.removeItem(key);
      if (draftVersion.current !== version) return;
      setSaved(value);
      setNotice(l("Saved on this device. Nothing was sent.", "Qalabkan ayaa lagu kaydiyey. Waxba lama dirin."));
      if (!value) setDraft(null);
    } catch {
      if (draftVersion.current !== version) return;
      setNotice(l("Couldn’t save locally. Select the text to copy it.", "Kaydinta way fashilantay. Dooro qoraalka oo koobi garee."));
    }
  }

  const back = useCallback(() => {
    Keyboard.dismiss();
    setMessage("");
    if (draft !== null) setDraft(null);
    else if (selected) setSelected(null);
    else if (result) setResult(null);
    else if (busy) {
      request.current?.abort();
      request.current = null;
      setBusy(false);
    } else if (camera && initialMode !== "image") setCamera(false);
    else if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, [busy, camera, draft, initialMode, selected, result, router]);

  useFocusEffect(useCallback(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (draft === null && !busy && !result && !camera) return false;
      back();
      return true;
    });
    return () => handler.remove();
  }, [back, camera, draft, busy, result]));

  // No effect or text change runs a supplier search. Photo data reaches this
  // branch only from the review screen's explicit sharing action.
  async function run(photo?: PhotoRequest) {
    Keyboard.dismiss();
    if (request.current || !canSearch || (photo && (photo.market !== market || !photo.consent || (preview && !staffMarket)))) return;
    if (!photo && (!text || text.length > (isLink ? 2048 : 160))) {
      setMessage(isLink ? l("Paste a direct product link.", "Geli linkiga badeecadda oo dhan.")
        : l("Use a name up to 160 characters.", "Geli magac aan ka badnayn 160 xaraf."));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("");
    try {
      let data: SearchResult;
      if (preview) {
        const credentials = await staffCredentials(controller.signal);
        if (request.current !== controller) return;
        data = photo
          ? await searchStaffPhoto(photo, credentials, controller.signal)
          : await searchStaffMarket({ text, market, kind: isLink ? "link" : "text" }, credentials, controller.signal);
      } else {
        data = await searchMarkets(
          photo ?? { text, market: isLink ? "auto" : market },
          controller.signal
        );
      }
      if (request.current !== controller) return;
      if (data.sources.some(source => source.state === "manual-review")) {
        setMessage(l("This product needs a manual check. Add the link to a quote request.", "Alaabtan waa in la hubiyaa. Ku dar linkiga codsiga qiimaha."));
        return;
      }
      setResult(data);
    } catch (error) {
      if (request.current !== controller) return;
      const status = error instanceof Error ? error.message : "";
      setMessage(photo && preview ? photoSearchError(status, l)
        : status === "wait" ? l("Search limit reached. Try again later.", "Xadkii raadinta waa la gaaray. Mar kale isku day.")
        : status === "busy" ? l("Wait 8 seconds between searches.", "Sug 8 ilbiriqsi inta u dhexeysa raadinta.")
        : status === "staff_session" ? l("Sign in to ChinaSuuq again.", "Mar kale gal ChinaSuuq.")
        : status === "permission_denied" ? l("This preview requires Manage Roles permission.", "Tijaabadani waxay u baahan tahay oggolaanshaha Manage Roles.")
        : status === "unverified_result" ? l("We couldn’t verify these products. Try a more specific name.", "Ma xaqiijin karno alaabtan. Geli magac gaar ah.")
        : status === "invalid_keyword" ? l("Use letters and numbers, up to 90 characters.", "Adeegso xarfo iyo tirooyin aan ka badnayn 90.")
        : status === "invalid_search" && isLink ? l("Use a direct item link with a product ID.", "Geli link ay ku jirto lambarka alaabta.")
        : l("Couldn’t complete the search. Try again.", "Raadintu way fashilantay. Mar kale isku day."));
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  const nested = draft !== null || !!result || busy || camera;
  const heading = draft !== null ? l("Quote draft", "Codsi qiime")
    : selected ? l("Product details", "Faahfaahinta")
    : result ? l("Market results", "Natiijooyinka")
    : busy ? l("Searching", "Raadin") : l("Find by image", "Sawir ku raadi");
  const prompt = l("Search or paste a link", "Raadi ama geli link");
  const warning = message ? <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text> : null;
  const backButton = (
    <GlassPressable accessibilityRole="button" accessibilityLabel={l("Back", "Noqo")} onPress={back} style={styles.icon}>
      <ArrowLeft size={21} color={COLORS.black} />
    </GlassPressable>
  );
  const savedButton = saved && draft === null && !busy ? (
    <GlassPressable
      accessibilityRole="button" accessibilityLabel={l("Saved quote draft", "Codsiga kaydsan")}
      onPress={() => { Keyboard.dismiss(); setNotice(""); setDraft(saved); }} style={styles.icon}
    >
      <FileText size={19} color={COLORS.primaryDark} />
    </GlassPressable>
  ) : null;
  const draftAction = (
    <GlassPressable tone="peach" style={[styles.textAction, styles.draft]} onPress={() => editDraft(text)}>
      <FileText size={15} color={COLORS.primaryDark} />
      <Text style={styles.textActionLabel}>{l("Draft a request", "Qor codsi")}</Text>
    </GlassPressable>
  );
  const submit = () => {
    Keyboard.dismiss();
    if (canSearch && text) void run();
  };
  const login = showLogin ? (
    <GlassPressable accessibilityRole="button" tone="peach" style={styles.submit}
      onPress={() => { Keyboard.dismiss(); router.push({ pathname: "/(auth)/login", params: { resume: "1" } }); }}>
      <Text style={styles.textActionLabel}>{l("Staff sign in · Live market search", "Gelitaanka shaqaalaha · Ka raadi suuqyada")}</Text>
      <ArrowRight size={17} color={COLORS.primaryDark} />
    </GlassPressable>
  ) : null;
  const field = (
    <View style={styles.header}>
      {backButton}
      <View style={[styles.entry, focused && styles.focused]}>
        <GlassFace radius={28} />
        {isLink ? <Link2 size={18} color={COLORS.primaryDark} /> : <Search size={18} color={COLORS.gray600} />}
        <TextInput
          ref={input}
          style={[styles.input, small && styles.narrowInput]}
          accessibilityRole="search"
          accessibilityLabel={prompt}
          value={query}
          onChangeText={(v) => { setMessage(""); setQuery(v); }}
          placeholder={initialMode === "link" ? l("Paste product link", "Geli linkiga") : small ? l("Search or paste", "Raadi ama geli") : prompt}
          placeholderTextColor={COLORS.gray500}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={submit}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          selectionColor={COLORS.primary}
        />
        {query.length > 0 && (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={l("Clear", "Nadiifi")} style={styles.icon}
            onPress={() => { setMessage(""); setQuery(""); input.current?.focus(); }}>
            <X size={18} color={COLORS.gray600} />
          </TouchableOpacity>
        )}
        {canSearch && !!text && !isLink ? (
          <GlassPressable accessibilityRole="button" accessibilityLabel={l("Search markets", "Ka raadi suuqyada")}
            style={styles.icon} tone="primary" onPress={submit}>
            <ArrowRight size={21} color={COLORS.black} />
          </GlassPressable>
        ) : (
          <GlassPressable accessibilityRole="button" accessibilityLabel={l("Find by image", "Sawir ku raadi")}
            tone="primary" style={styles.icon} onPress={() => { Keyboard.dismiss(); setMessage(""); setCamera(true); }}>
            <Camera size={21} color={COLORS.black} />
          </GlassPressable>
        )}
      </View>
    </View>
  );
  // These controls scroll away with the catalogue, leaving only the search
  // field fixed, including on landscape phones with the keyboard open.
  const controls = (
    <View style={styles.controls}>
      <MarketChoice value={market} onChange={(id) => { setMessage(""); setMarket(id); }} />
      {warning}
      {login}
      {staffMarket && !!text && (
        <GlassPressable accessibilityRole="button" tone="primary" style={styles.submit} onPress={submit}>
          <Search size={18} color={COLORS.black} />
          <Text style={styles.submitLabel}>{l("Search " + names[staffMarket], "Ka raadi " + names[staffMarket])}</Text>
        </GlassPressable>
      )}
      {(!apiConfigured || !!text || !!saved) && (
        <View style={styles.actions}>
          <Text style={styles.offline}>
            {apiConfigured ? (text ? l("Submit to search markets", "Riix fallaarta si aad suuqyada uga raadiso") : "")
              : market === "yiwugo" ? l("YiwuGo search isn’t available yet.", "Raadinta YiwuGo weli lama heli karo.")
              : !preview ? l("Browsing the ChinaSuuq catalogue", "Waxaad eegaysaa liiska ChinaSuuq")
              : !staffMarket ? l("For live search, choose 1688, Alibaba.com or ChinaGoods.", "Si aad toos u raadiso, dooro 1688, Alibaba.com ama ChinaGoods.")
              : text ? l("Staff preview · Uses free credits", "Tijaabada shaqaalaha · Dhibcaha bilaashka ah")
              : l("Enter a product name to search " + names[staffMarket], "Geli magaca alaabta si aad uga raadiso " + names[staffMarket])}
          </Text>
          {(!!text || !!message) && draftAction}
          {savedButton}
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.page}>
      <LinearGradient colors={["#FFF3E6", "#FFFCF9", "#FFFFFF"]} locations={[0, 0.24, 1]} style={StyleSheet.absoluteFill} />
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {nested ? (
          <View style={styles.header}>
            {backButton}
            <Text accessibilityRole="header" style={[styles.heading, small && styles.smHeading]}>{heading}</Text>
            {savedButton}
          </View>
        ) : field}

        {draft !== null ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            <Text style={styles.note}>{l("Edit the quantity and details. Only the text is saved on this device.",
              "Wax ka beddel tirada iyo faahfaahinta. Qoraalka keliya ayaa ku kaydsamaya qalabkan.")}</Text>
            <TextInput
              accessibilityLabel={l("Quote draft", "Codsi qiime")}
              multiline maxLength={3000} textAlignVertical="top" value={draft}
              onChangeText={(v) => { setDraft(v); setNotice(""); }} style={styles.editor}
            />
            <GlassPressable accessibilityRole="button" tone="primary" disabled={!draft.trim()} style={styles.submit} onPress={() => storeDraft(draft.trim())}>
              <Text style={styles.submitLabel}>{saved ? l("Replace saved draft", "Beddel codsiga kaydsan") : l("Save draft", "Kaydi codsiga")}</Text>
            </GlassPressable>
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
        ) : camera ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            {warning}
            <SearchCamera
              city={city} market={market} setMarket={setMarket}
              staffMarkets={preview ? checkStaffPhotos : undefined}
              login={login} onSearch={run}
              onKeyword={(v) => { onExample(v); setMessage(""); setCamera(false); }}
              onDraft={editDraft}
            />
          </ScrollView>
        ) : isLink ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            <View style={styles.linkIcon}><Link2 color={COLORS.primaryDark} size={32} /></View>
            <Text style={styles.title}>{l("Product link", "Linkiga alaabta")}</Text>
            <Text style={styles.note}>{apiConfigured
              ? l("Use a direct item link from 1688, Alibaba.com, YiwuGo or ChinaGoods.", "Geli linkiga alaabta ee 1688, Alibaba.com, YiwuGo ama ChinaGoods.")
              : preview ? l("Use a direct 1688 or Alibaba.com product link.", "Geli linkiga alaabta ee 1688 ama Alibaba.com.")
              : l("Save this link in a quote request on this device.", "Linkigan ku kaydi codsiga qiimaha qalabkan.")}</Text>
            {warning}
            {login}
            {canSearch && (
              <GlassPressable accessibilityRole="button" tone="primary" style={styles.submit} onPress={submit}>
                <Text style={styles.submitLabel}>{l("Check product link", "Hubi linkiga")}</Text>
                <ArrowRight size={19} color={COLORS.black} />
              </GlassPressable>
            )}
            {draftAction}
            {!!saved && <View style={styles.saved}>{savedButton}</View>}
          </ScrollView>
        ) : children(controls)}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.warmWhite },
  wrap: { flex: 1, width: "100%", maxWidth: 640, alignSelf: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 12, marginTop: 8, marginBottom: 7 },
  heading: { flex: 1, fontFamily: FONTS.bold, fontSize: 23, letterSpacing: -0.8, color: COLORS.black },
  smHeading: { fontSize: 21 },
  icon: { height: 44, width: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  section: { paddingHorizontal: 18, paddingBottom: 32, gap: 14 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: 15 },
  linkIcon: { alignSelf: "center", width: 66, height: 66, marginTop: 20, backgroundColor: COLORS.softOrange, borderRadius: 33, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 23, fontFamily: FONTS.bold, letterSpacing: -0.9, color: COLORS.black, textAlign: "center" },
  note: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.textSecondary, textAlign: "center" },
  offline: { flexGrow: 1, flexShrink: 1, flexBasis: 115, fontFamily: FONTS.medium, fontSize: 12, lineHeight: 17, color: COLORS.textSecondary },
  error: { color: "#A43304", fontFamily: FONTS.medium, fontSize: 13, lineHeight: 19, paddingVertical: 7 },
  entry: {
    flex: 1, minWidth: 0, borderColor: COLORS.border, backgroundColor: COLORS.white, borderRadius: 28,
    borderWidth: 1.5, flexDirection: "row", alignItems: "center", paddingLeft: 13, paddingRight: 3,
    minHeight: 53, shadowColor: "#643717", shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
  },
  focused: { borderColor: COLORS.primary, shadowColor: COLORS.primary, shadowOpacity: 0.14 },
  input: { outlineWidth: 0, outlineStyle: "solid", flex: 1, minWidth: 0, color: COLORS.black, fontFamily: FONTS.regular, fontSize: 15, minHeight: 47, padding: 0, marginHorizontal: 7 },
  narrowInput: { fontSize: 14, marginHorizontal: 4 },
  editor: { backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, borderRadius: 18, minHeight: 205, padding: 16, color: COLORS.black, fontSize: 15, fontFamily: FONTS.regular },
  submit: { borderRadius: 27, minHeight: 52, paddingHorizontal: 16, gap: 9, alignItems: "center", justifyContent: "center", flexDirection: "row" },
  submitLabel: { color: COLORS.black, fontFamily: FONTS.bold, fontSize: 15, flexShrink: 1, textAlign: "center" },
  textAction: { minHeight: 44, gap: 6, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  textActionLabel: { fontSize: 12.5, color: COLORS.primaryDark, fontFamily: FONTS.bold, flexShrink: 1 },
  controls: { paddingHorizontal: 16, gap: 2 },
  draft: { paddingHorizontal: 12, borderRadius: 24, shadowOpacity: .04, elevation: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 2, flexWrap: "wrap" },
  saved: { alignItems: "center" },
});
