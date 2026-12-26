import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import React, { useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { ArrowRight, ArrowUpRight, ChevronRight, MessageCircle, Info } from "lucide-react-native";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS, SITE_URL, WHATSAPP_LINK } from "@/lib/constants";
import { quoteUrl } from "@/lib/pickCatalog";
import type { SomaliaPick } from "@/lib/somaliaPicks";
import { BackButton } from "@/components/ui/BackButton";
import { PickHeart, useSavedPicks } from "@/components/home/SavedPicks";
import QuantitySelector from "./QuantitySelector";
import ScreenReveal from "./ScreenReveal";

export function PickDetail({ item }: { item: SomaliaPick }) {
  const saved = useSavedPicks();
  const { height } = useWindowDimensions();
  const [qty, setQty] = useState(1);
  const { locale, t } = useI18n();
  const router = useRouter();
  const so = locale === "so";
  const title = so ? item.titleSo : item.title;
  const category = so ? item.categorySo : item.category;
  const description = so ? item.descriptionSo : item.description;
  const request = () => {
    const url = quoteUrl(SITE_URL, title + "\n" + description, qty, item.id);
    void Linking.openURL(url).catch(() => Alert.alert(so ? "Bogga lama furi karo" : "Couldn’t open quote form",
      so ? "Isku day mar kale ama adeegso WhatsApp." : "Please try again or use WhatsApp."));
  };
  const message = () => {
    const text = (so
      ? "Salaan ChinaSuuq, waxaan rabaa qiimaha alaabtan."
      : "Hello ChinaSuuq, please quote this item.") +
      "\n" + title + " × " + qty + "\n" + description + "\n" + item.id;
    void Linking.openURL(WHATSAPP_LINK + "?text=" + encodeURIComponent(text))
      .catch(() => Alert.alert(so ? "WhatsApp lama furi karo" : "Couldn’t open WhatsApp"));
  };
  return (
    <SafeAreaView style={styles.screen}>
      <LinearGradient colors={["#FFF0DE", "#FFFBF6", "#FFFFFF"]} locations={[0, .44, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.header}>
        <BackButton fallback="/(tabs)/home" />
        <Text numberOfLines={1} style={styles.headerTitle}>{so ? "Xulashada Soomaaliya" : "Top picks for Somalia"}</Text>
        <PickHeart item={item} saved={saved} />
      </View>
      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <ScreenReveal>
          <View style={[styles.hero, { maxWidth: Math.min(420, Math.max(215, height * .407)) }]}>
            <Image accessibilityLabel={title} style={styles.photo} source={item.image} contentFit="contain" />
            <View style={styles.note}>
              <GlassFace radius={16} />
              <Text style={styles.noteText}>{so ? "Sawir tusaale ah" : "Illustrative image"}</Text>
            </View>
          </View>
        </ScreenReveal>
        <ScreenReveal delay={45}>
          <GlassPressable tone="peach" accessibilityRole="button" style={styles.link}
            onPress={() => router.push({pathname: "/search", params: {tab: "picks", category: item.slug}})}>
            <Text style={styles.category}>{category}</Text>
            <ChevronRight size={16} color={COLORS.primaryDark} />
          </GlassPressable>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
        </ScreenReveal>
        <ScreenReveal delay={85}>
          <View style={styles.quantity}>
            <Text style={styles.label}>{t("product.quantity")}</Text>
            <QuantitySelector value={qty} onChange={setQty} />
          </View>
          <View style={styles.info}>
            <Info size={16} color={COLORS.primaryDark} />
            <Text style={styles.explanation}>{so
              ? "Waxaad codsan kartaa qiime. Kooxdu waxay kuu xaqiijinaysaa helitaanka, qiimaha iyo tirada ugu yar."
              : "Request a quote to confirm availability, unit price and minimum order with a supplier."}</Text>
          </View>
          <GlassPressable accessibilityRole="button" style={styles.market}
            onPress={() => router.push({pathname: "/search", params: {marketplace: "1688", q: item.title}})}>
            <Image source={require("../../../assets/marketplaces/1688.webp")} style={styles.icon} />
            <Text style={styles.search}>{so ? "Ka raadi 1688" : "Find similar items on 1688"}</Text>
            <ArrowUpRight size={18} color={COLORS.black} />
          </GlassPressable>
        </ScreenReveal>
      </ScrollView>
      <View style={styles.footer}>
        <GlassFace radius={30} />
        <GlassPressable tone="whatsapp" accessibilityRole="button" onPress={message}
          accessibilityLabel={so ? "WhatsApp naga weydii" : "Ask on WhatsApp"}
          style={({pressed}) => [styles.whatsapp, pressed && styles.pressed]}>
          <MessageCircle size={22} color={COLORS.black} />
        </GlassPressable>
        <GlassPressable tone="primary" accessibilityRole="button" onPress={request}
          style={({pressed}) => [styles.quote, pressed && styles.pressed]}>
          <Text style={styles.quoteText}>{so ? "Codso qiime" : "Request a quote"}</Text>
          <ArrowRight color={COLORS.black} size={20} />
        </GlassPressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: { alignSelf: "center", width: "100%", maxWidth: 650, paddingHorizontal: 16, paddingVertical: 9,
    flexDirection: "row", alignItems: "center", gap: 10 },
  headerTitle: { flex: 1, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center", fontSize: 16, letterSpacing: -.45 },
  scroll: { flex: 1 },
  content: { alignSelf: "center", width: "100%", maxWidth: 650, paddingHorizontal: 18, paddingBottom: 24 },
  hero: { alignSelf: "center", width: "100%", aspectRatio: 1, borderRadius: 26, backgroundColor: COLORS.white,
    shadowColor: "#713A11", shadowOpacity: .09, shadowOffset: { width: 0, height: 5 }, shadowRadius: 13, elevation: 2, padding: 3 },
  photo: { width: "100%", height: "100%", borderRadius: 23, backgroundColor: COLORS.gray100 },
  note: { position: "absolute", left: 13, bottom: 13, borderRadius: 16, paddingHorizontal: 11,
    paddingVertical: 6, backgroundColor: "#FFFFFFEB", maxWidth: "85%" },
  noteText: { fontFamily: FONTS.medium, color: COLORS.gray700, fontSize: 11.5 },
  link: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44, alignSelf: "flex-start", marginTop: 12,
    paddingHorizontal: 14, borderRadius: 22, maxWidth: "100%", shadowOpacity: .03, elevation: 1 },
  category: { flexShrink: 1, fontFamily: FONTS.semibold, color: COLORS.primaryDark, fontSize: 13 },
  title: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 25, lineHeight: 31, letterSpacing: -.85, marginTop: 8 },
  description: { fontFamily: FONTS.regular, color: COLORS.gray700, fontSize: 14.5, lineHeight: 21, marginTop: 5 },
  quantity: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8,
    borderTopColor: COLORS.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, marginTop: 14 },
  label: { fontSize: 16, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -.35 },
  info: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 11 },
  explanation: { flex: 1, fontSize: 13, fontFamily: FONTS.regular, color: COLORS.gray600, lineHeight: 19 },
  market: { flexDirection: "row", alignItems: "center", gap: 12, padding: 11, borderRadius: 18, marginTop: 16,
    borderWidth: 1, borderColor: COLORS.border },
  icon: { width: 34, height: 34, borderRadius: 10 },
  search: { flex: 1, color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 14 },
  footer: { maxWidth: 628, alignSelf: "center", width: "95%", flexDirection: "row", alignItems: "center", gap: 10,
    padding: 7, borderRadius: 33, marginVertical: 7, borderWidth: 1, borderColor: COLORS.border, backgroundColor: "#FFFFFFED",
    shadowColor: "#552708", shadowOpacity: .13, shadowOffset: { width: 0, height: 3 }, shadowRadius: 13, elevation: 4 },
  whatsapp: { alignItems: "center", justifyContent: "center", width: 52, height: 52, borderRadius: 26 },
  quote: { flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10,
    paddingHorizontal: 14, paddingVertical: 9, minHeight: 52, borderRadius: 26 },
  quoteText: { flexShrink: 1, textAlign: "center", fontSize: 16, color: COLORS.black, fontFamily: FONTS.bold },
  pressed: { opacity: .78 },
});
