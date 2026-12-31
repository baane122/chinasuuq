import { type ComponentRef, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ArrowLeft, ArrowRight, Camera, FileText, Link2, RefreshCw, Search, X } from "lucide-react-native";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";
import {
  apiConfigured, availablePhotoMarkets, availableCustomerPhotoMarkets, searchMarkets, searchCustomerMarket, searchCustomerPhoto,
  type Listing, type SearchResult,
} from "@/lib/marketApi";
import { COLORS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { useAuthStore } from "@/store/auth";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { SearchCamera, photoSearchError, type PhotoRequest } from "./SearchCamera";
import { SearchResults } from "./SearchResults";
import { mergeListingDetail, listingLink, listingProduct, marketLineIssue, marketQuantity } from "@/lib/listingCart";
import { englishSelection, useEnglishListings } from "@/lib/useEnglishListings";
import { createSearchMemory, runWithSearchDeadline } from "@/lib/unifiedSearch";
import { MarketChoice, MarketLogo, names, type Selection } from "./SearchMarkets";

type Mode = "image" | "link" | "keyword";
type Props = {
  initialMode: Mode;
  activeMarket: Selection;
  setMarket: (value: Selection) => void;
  query: string;
  setQuery: (next: string) => void;
  onExample: (next: string) => void;
  focusOnOpen: boolean;
  children: (controls: ReactNode, busy: boolean) => ReactNode;
};

export const looksLikeLink = (s: string) =>
  /(?:[a-z][\w+.-]*:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}\/|^(?:data|file|javascript):)/i.test(s);

function SearchProgress({ market, onCancel }: { market: Selection; onCancel: () => void }) {
  const so = useI18n().locale === "so";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  const name = market === "auto" ? (so ? "Suuqyada" : "Markets") : names[market];
  return (
    <View style={styles.progress}>
      {market !== "auto" && <MarketLogo market={market} size={32} />}
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.progressTitle}>
          <ActivityIndicator size="small" color={COLORS.primaryDark} />
          <Text style={styles.sourceName} accessibilityLiveRegion="polite">{name}</Text>
        </View>
        <Text style={styles.caption}>{!slow
          ? (so ? "Alaabta ayaa la raadinayaa…" : "Finding products…")
          : (so ? "Jawaabta suuqa ayaa yara daahday." : "The supplier is taking a little longer.")}</Text>
      </View>
      <GlassPressable accessibilityRole="button" onPress={onCancel} style={styles.stop}>
        <Text style={styles.textActionLabel}>{so ? "Jooji" : "Cancel"}</Text>
      </GlassPressable>
    </View>
  );
}

// The default endpoint accepts only customer search actions. A signed-in
// account and a guest use exactly the same public project credentials.
const customerEndpoint = { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
const checkPhotoMarkets = (signal: AbortSignal) => apiConfigured
  ? availablePhotoMarkets()
  : availableCustomerPhotoMarkets(customerEndpoint, signal);

// A new session gets a fresh cache, including after sign-out. An old, late
// callback keeps its old reference and cannot populate the new session.
let sessionMemory = createSearchMemory();
useAuthStore.subscribe((state, prev) => {
  if (state.user?.id !== prev.user?.id) sessionMemory = createSearchMemory();
});

export function SearchStudio(props: Props) {
  const user = useAuthStore((state) => state.user);
  // Account changes discard private drafts, photo previews and in-flight work.
  return <Studio key={user?.id ?? "guest"} {...props} account={user?.id} destination={user?.city} />;
}

function Studio({
  initialMode, activeMarket: market, setMarket, query, setQuery, onExample, focusOnOpen, children, account, destination,
}: Props & { account?: string; destination?: string }) {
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
  const detailRequest = useRef<AbortController | null>(null);
  const lastDetail = useRef<{ row: Listing; checked: number } | null>(null);
  const draftVersion = useRef(0);
  const memory = sessionMemory;
  const english = useEnglishListings(result);
  const stop = useCallback(() => {
    detailRequest.current?.abort();
    detailRequest.current = null;
    const pending = request.current;
    request.current = null;
    pending?.abort();
    setBusy(false);
  }, []);
  const small = useWindowDimensions().width < 360;
  const key = "chinasuuq.quote.v1." + (account || "guest");
  const text = query.trim();
  const isLink = looksLikeLink(text);
  // All combines the markets already searched. Start a cold search with
  // one named supplier so a single tap never spends multiple allowances.
  const keyword = !camera && !isLink;
  const target = market === "auto" && !apiConfigured ? "1688" : market;
  const canSearch = isLink || target !== "yiwugo";
  const showSearch = keyword && canSearch && !!text;
  // Route params and catalogue filters can change independently of the input.
  const lastTerm = useRef(query);
  useEffect(() => {
    stop();
    if (lastTerm.current !== query) {
      lastTerm.current = query;
      setSelected(null);
      setResult(null);
    }
    setMessage("");
  }, [market, query, stop]);
  const chooseMarket = (id: Selection) => {
    if (market === id) return;
    stop();
    setMessage("");
    setSelected(null);
    setResult(keyword ? memory.read(text, id) : null);
    setMarket(id);
  };
  const editQuery = (next: string) => {
    stop();
    setMessage("");
    setResult(null);
    setSelected(null);
    setQuery(next);
  };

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
      detailRequest.current?.abort();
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
    else if (selected) { detailRequest.current?.abort(); setSelected(null); }
    else if (busy) {
      request.current?.abort();
      request.current = null;
      setBusy(false);
    } else if (result) setResult(null);
    else if (camera && initialMode !== "image") setCamera(false);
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
    if (request.current || !canSearch) return;
    if (photo && (photo.market !== market || !photo.consent || market === "auto" || market === "yiwugo")) return;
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
      const data = await runWithSearchDeadline(controller, async () => {
        if (apiConfigured) return searchMarkets(photo ?? { text, market: isLink ? "auto" : target }, controller.signal);
        return photo ? searchCustomerPhoto(photo, customerEndpoint, controller.signal)
          : searchCustomerMarket({ text, market: target, kind: isLink ? "link" : "text" }, customerEndpoint, controller.signal);
      }, photo ? 36_000 : apiConfigured ? 18_000 : keyword ? 21_000 : 24_000);
      if (request.current !== controller) return;
      if (data.sources.some(source => source.state === "manual-review")) {
        setMessage(l("This product needs a manual check. Add the link to a quote request.", "Alaabtan waa in la hubiyaa. Ku dar linkiga codsiga qiimaha."));
        return;
      }
      if (keyword && data.kind === "text") {
        memory.save(text, data);
        // Keep already searched markets in All when refreshing the default.
        if (market === "auto" && !apiConfigured && data.sources[0]?.items.length) {
          const others = memory.read(text, "auto")?.sources.filter(s => s.market !== target) ?? [];
          if (others.length) return setResult({ ...data, sources: [...data.sources, ...others] });
        }
      }
      setResult(data);
    } catch (error) {
      if (request.current !== controller) return;
      const status = error instanceof Error ? error.message : "";
      setMessage(status === "search_timeout" ? l("The supplier took too long. Try another market or browse the catalogue.", "Suuqu wuu dib dhacay. Dooro suuq kale ama eeg liiska.")
        : photo ? photoSearchError(status, l)
        : status === "wait" ? l("Search limit reached. Try again later.", "Xadkii raadinta waa la gaaray. Mar kale isku day.")
        : status === "busy" ? l("Wait 8 seconds between searches.", "Sug 8 ilbiriqsi inta u dhexeysa raadinta.")
        : status === "service_unavailable" ? l("Live search is temporarily unavailable. Try another market or browse the catalogue.", "Raadinta tooska ah hadda lama heli karo. Dooro suuq kale ama eeg liiska.")
        : status === "unverified_result" ? l("We couldn’t verify these products. Try a more specific name.", "Ma xaqiijin karno alaabtan. Geli magac gaar ah.")
        : status === "invalid_keyword" ? l("Use letters and numbers, up to 90 characters.", "Adeegso xarfo iyo tirooyin aan ka badnayn 90.")
        : status === "invalid_search" && isLink ? l("Use a direct item link with a product ID.", "Geli link ay ku jirto lambarka alaabta.")
        : l("Couldn’t complete the search. Try again.", "Raadintu way fashilantay. Mar kale isku day."));
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  // The buyer explicitly requested this product. Resolve exactly one item
  // and discard the response if they left it or changed accounts.
  async function checkListing(item: Listing, signal: AbortSignal, purpose: "purchase" | "photos" = "purchase") {
    const url = listingLink(item);
    if (!url || !result || !selected || signal.aborted ||
        selected.id !== item.id || selected.market !== item.market) throw new Error("unverified_result");
    if (detailRequest.current) throw new Error("busy");
    const controller = new AbortController();
    detailRequest.current = controller;
    const cancel = () => controller.abort();
    signal.addEventListener("abort", cancel);
    try {
      // A single requested lookup can supply photos and order terms. Reuse
      // the verified response if the buyer checks the other immediately.
      const recent = lastDetail.current;
      let row: Listing;
      if (recent && recent.row.id === item.id && recent.row.market === item.market &&
          Date.now() - recent.checked < 60_000 && purpose === "purchase") {
        row = recent.row;
        lastDetail.current = null;
      } else {
        const detail = await runWithSearchDeadline(controller, async () =>
          apiConfigured ? searchMarkets({ text: url, market: item.market }, controller.signal)
            : searchCustomerMarket({ text: url, market: item.market, kind: "link" }, customerEndpoint, controller.signal),
          apiConfigured ? 18_000 : 24_000);
        if (detail.kind !== "link" || detail.sources.length !== 1 || detail.sources[0].items.length !== 1 ||
            detail.sources[0].market !== item.market) throw new Error("unverified_result");
        row = detail.sources[0].items[0];
      }
      if (signal.aborted || controller.signal.aborted || detailRequest.current !== controller ||
          useAuthStore.getState().user?.id !== account) throw new Error("cancelled");
      const updated = mergeListingDetail(item, row, purpose === "photos");
      if (purpose === "photos") {
        lastDetail.current = { row, checked: Date.now() };
      } else {
        const product = listingProduct(updated);
        if (marketLineIssue(product, marketQuantity(product).first, locale)) throw new Error("incomplete");
      }
      const sources = result.sources.map(source => source.market !== row.market ? source : {
        ...source, items: source.items.map(old => old.id === row.id ? updated : old),
      });
      if (keyword) memory.update(text, sources.find(s => s.market === row.market)!);
      setResult({ ...result, sources });
      setSelected(updated);
    } finally {
      if (detailRequest.current === controller) detailRequest.current = null;
      signal.removeEventListener("abort", cancel);
    }
  }

  const openSelection = useCallback((item: Listing | null) => {
    stop();
    setSelected(item);
  }, [stop]);

  const nested = draft !== null || !!selected || camera || (!keyword && (!!result || busy));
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
    if (busy || !text) return;
    const existing = keyword ? memory.read(text, market) : null;
    if (existing) {
      setMessage("");
      setResult(existing);
      return;
    }
    if (canSearch) void run();
    else setMessage(l("Choose 1688, Alibaba.com or ChinaGoods for live results.", "Dooro 1688, Alibaba.com ama ChinaGoods si aad toos u raadiso."));
  };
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
          onChangeText={editQuery}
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
            onPress={() => { editQuery(""); input.current?.focus(); }}>
            <X size={18} color={COLORS.gray600} />
          </TouchableOpacity>
        )}
        <GlassPressable accessibilityRole="button" accessibilityLabel={l("Find by image", "Sawir ku raadi")}
          tone="primary" style={styles.icon} onPress={() => { Keyboard.dismiss(); stop(); setMessage(""); setResult(null); setCamera(true); }}>
          <Camera size={21} color={COLORS.black} />
        </GlassPressable>
      </View>
    </View>
  );
  // These controls scroll away with the catalogue, leaving only the search
  // field fixed, including on landscape phones with the keyboard open.
  const picker = <MarketChoice value={market} onChange={chooseMarket} />;
  const progress = <SearchProgress market={isLink && !camera ? "auto" : target} onCancel={stop} />;
  const previous = keyword && !!memory.read(text, market);
  const controls = (
    <View style={styles.controls}>
      {picker}
      {warning}
      {busy ? progress : showSearch ? (
        <View style={styles.actionLine}>
          <GlassPressable accessibilityRole="button" tone="primary" style={[styles.submit, { flex: 1 }]} onPress={submit}>
            <Search size={18} color={COLORS.black} />
            <Text style={styles.submitLabel}>{previous ? l("View results", "Eeg natiijooyinka")
              : target === "auto" ? l("Search markets", "Ka raadi suuqyada")
              : l("Search " + names[target], "Ka raadi " + names[target])}</Text>
          </GlassPressable>
          {savedButton}
        </View>
      ) : null}
      {!busy && (market === "yiwugo" || !showSearch || !!message) && (
        <View style={styles.actions}>
          <Text style={styles.offline}>
            {market === "yiwugo" ? l("YiwuGo · Catalogue only", "YiwuGo · Liiska keliya")
              : message ? ""
              : market === "auto" ? l("Search by name or choose a market.", "Magac ku raadi ama dooro suuq.")
              : l("Enter a product name to search " + names[market], "Geli magaca alaabta si aad uga raadiso " + names[market])}
          </Text>
          {(!!text || !!message) && draftAction}
          {!showSearch && savedButton}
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
        ) : busy && !keyword && !camera ? (
          <View style={styles.section}>{progress}</View>
        ) : result ? (
          <>
          {keyword && !selected && <View style={styles.controls}>
            {picker}
            <View style={styles.actionLine}>
              <Text style={styles.sourceName} accessibilityLiveRegion="polite">{busy ? l("Refreshing…", "Cusboonaysiin…") : l("Supplier results", "Alaabta suuqa")}</Text>
              {canSearch && <GlassPressable style={styles.icon} accessibilityRole="button"
                accessibilityLabel={busy ? l("Cancel search", "Jooji raadinta")
                  : l("Refresh " + (target === "auto" ? "markets" : names[target]), "Cusboonaysii raadinta")}
                onPress={busy ? stop : () => void run()}>
                {busy ? <X color={COLORS.primaryDark} size={19} /> : <RefreshCw color={COLORS.primaryDark} size={18} />}
              </GlassPressable>}
              <GlassPressable style={styles.stop} onPress={() => { stop(); setMessage(""); setResult(null); }} accessibilityRole="button">
                <Text style={styles.textActionLabel}>{l("Catalogue", "Liiska")}</Text>
              </GlassPressable>
            </View>
            {warning}
          </View>}
          <SearchResults key={market} unified={keyword}
            result={english ?? result} selected={englishSelection(english, selected)} setSelected={openSelection} onBack={back}
            onCheck={checkListing}
          />
          </>
        ) : camera ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            {warning}
            <SearchCamera
              city={city} market={market} setMarket={setMarket}
              checkMarkets={checkPhotoMarkets}
              progress={busy ? progress : null}
              onSearch={run}
              onKeyword={(v) => { onExample(v); setMessage(""); setCamera(false); }}
              onDraft={editDraft}
            />
          </ScrollView>
        ) : isLink ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.section}>
            <View style={styles.linkIcon}><Link2 color={COLORS.primaryDark} size={32} /></View>
            <Text style={styles.title}>{l("Product link", "Linkiga alaabta")}</Text>
            <Text style={styles.note}>{l("Use a direct 1688 or Alibaba.com product link.", "Geli linkiga alaabta ee 1688 ama Alibaba.com.")}</Text>
            {warning}
            <GlassPressable accessibilityRole="button" tone="primary" style={styles.submit} onPress={submit}>
              <Text style={styles.submitLabel}>{l("Check product link", "Hubi linkiga")}</Text>
              <ArrowRight size={19} color={COLORS.black} />
            </GlassPressable>
            {draftAction}
            {!!saved && <View style={styles.saved}>{savedButton}</View>}
          </ScrollView>
        ) : children(controls, busy)}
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
  actionLine: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 5 },
  square: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  progress: { padding: 12, borderRadius: 22, borderWidth: 1, borderColor: "#FFD6B2", backgroundColor: "#FFF8EF", flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 6 },
  progressTitle: { flexDirection: "row", gap: 7, alignItems: "center" },
  sourceName: { flex: 1, fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black },
  caption: { fontSize: 12, lineHeight: 17, fontFamily: FONTS.medium, color: COLORS.textSecondary },
  stop: { minHeight: 44, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 22 },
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
