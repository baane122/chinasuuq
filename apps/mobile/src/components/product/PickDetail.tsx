import React, { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { ArrowRight, ArrowUpRight, ChevronRight, MessageCircle } from "lucide-react-native";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS, SITE_URL, WHATSAPP_LINK } from "@/lib/constants";
import { quoteUrl } from "@/lib/pickCatalog";
import type { SomaliaPick } from "@/lib/somaliaPicks";
import { BackButton } from "@/components/ui/BackButton";
import { PickHeart, useSavedPicks } from "@/components/home/SavedPicks";
import QuantitySelector from "./QuantitySelector";

export function PickDetail({ item }: { item: SomaliaPick }) {
  const saved = useSavedPicks();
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
      <View style={styles.header}>
        <BackButton fallback="/(tabs)/home" />
        <Text numberOfLines={1} style={styles.headerTitle}>{so ? "Xulashada Soomaaliya" : "Top picks for Somalia"}</Text>
        <PickHeart item={item} saved={saved} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Image accessibilityLabel={title} style={styles.photo} source={item.image} contentFit="contain" />
        <Text style={styles.note}>{so ? "Sawir tusaale ah" : "Illustrative image"}</Text>
        <Pressable accessibilityRole="button" style={styles.link}
          onPress={() => router.push({pathname: "/search", params: {tab: "picks", category: item.slug}})}>
          <Text style={styles.category}>{category}</Text>
          <ChevronRight size={16} color={COLORS.primaryDark} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        <Text style={styles.description}>{description}</Text>
        <View style={styles.rule} />
        <View style={styles.quantity}>
          <Text style={styles.label}>{t("product.quantity")}</Text>
          <QuantitySelector value={qty} onChange={setQty} />
        </View>
        <Text style={styles.explanation}>{so
          ? "Waxaad codsan kartaa qiime. Kooxdu waxay kuu xaqiijinaysaa helitaanka, qiimaha iyo tirada ugu yar."
          : "Request a quote to confirm availability, unit price and minimum order with a supplier."}</Text>
        <Pressable accessibilityRole="button" style={styles.market}
          onPress={() => router.push({pathname: "/marketplace/[marketplace]", params: {marketplace: "1688", q: item.title}})}>
          <Image source={require("../../../assets/marketplaces/1688.webp")} style={styles.icon} />
          <Text style={styles.search}>{so ? "Ka raadi 1688" : "Find similar items on 1688"}</Text>
          <ArrowUpRight size={18} color={COLORS.black} />
        </Pressable>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={message}
          accessibilityLabel={so ? "WhatsApp naga weydii" : "Ask on WhatsApp"}
          style={({pressed}) => [styles.whatsapp, pressed && styles.pressed]}>
          <MessageCircle size={22} color={COLORS.black} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={request}
          style={({pressed}) => [styles.quote, pressed && styles.pressed]}>
          <Text style={styles.quoteText}>{so ? "Codso qiime" : "Request a quote"}</Text>
          <ArrowRight color={COLORS.black} size={20} />
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  header: { alignSelf: "center", width: "100%", maxWidth: 650, paddingHorizontal: 16, paddingVertical: 10,
    flexDirection: "row", alignItems: "center", gap: 10 },
  headerTitle: { flex: 1, fontFamily: FONTS.semibold, color: COLORS.black, textAlign: "center", fontSize: 15 },
  content: { alignSelf: "center", width: "100%", maxWidth: 650, paddingHorizontal: 18, paddingBottom: 28 },
  photo: { alignSelf: "center", width: "100%", maxWidth: 420, aspectRatio: 1,
    borderRadius: 22, backgroundColor: COLORS.softOrange },
  note: { textAlign: "center", fontFamily: FONTS.regular, color: COLORS.gray600, marginTop: 8, fontSize: 12 },
  link: { flexDirection: "row", alignItems: "center", gap: 3, minHeight: 44, alignSelf: "flex-start" },
  category: { fontFamily: FONTS.semibold, color: COLORS.gray700, fontSize: 13 },
  title: { fontFamily: FONTS.bold, color: COLORS.black, fontSize: 27, lineHeight: 32, letterSpacing: -1 },
  description: { fontFamily: FONTS.regular, color: COLORS.gray700, fontSize: 15, lineHeight: 23, marginTop: 8 },
  rule: { marginVertical: 20, height: 1, backgroundColor: COLORS.border },
  quantity: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  label: { fontSize: 17, fontFamily: FONTS.semibold, color: COLORS.black },
  explanation: { fontSize: 13, fontFamily: FONTS.regular, color: COLORS.gray600, lineHeight: 20, marginTop: 6 },
  market: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 16, marginTop: 20,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.white },
  icon: { width: 36, height: 36, borderRadius: 10 },
  search: { flex: 1, color: COLORS.black, fontFamily: FONTS.semibold, fontSize: 14 },
  footer: { width: "100%", maxWidth: 650, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 10,
    padding: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: COLORS.border },
  whatsapp: { alignItems: "center", justifyContent: "center", width: 54, height: 54, borderColor: COLORS.border,
    borderWidth: 1, borderRadius: 27, backgroundColor: COLORS.white },
  quote: { flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10,
    paddingHorizontal: 14, minHeight: 54, borderRadius: 27, backgroundColor: COLORS.primary },
  quoteText: { flexShrink: 1, fontSize: 16, color: COLORS.black, fontFamily: FONTS.semibold },
  pressed: { opacity: .7 },
});
