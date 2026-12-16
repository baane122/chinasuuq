import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { ExternalLink, ShoppingBag } from "lucide-react-native";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FadeIn } from "@/components/animations/FadeIn";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { useI18n } from "@/lib/i18n";
import { getMarketplace, type MarketplaceId } from "@/lib/marketplaces";
import { COLORS, FONTS } from "@/lib/theme";

// react-native-webview has no browser renderer. Let shoppers open the actual
// store in another tab or browse its products in the local catalog.
export function WebStore({ id, url }: { id: MarketplaceId; url: string }) {
  const market = getMarketplace(id);
  const so = useI18n().locale === "so";
  const router = useRouter();
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.bar}><BackButton fallback="/(tabs)/markets" /><Text style={styles.brand}>ChinaSuuq</Text></View>
      <ScrollView contentContainerStyle={styles.content}>
        <FadeIn style={styles.body}>
          <Image source={market.icon} style={styles.logo} contentFit="contain" />
          <Text accessibilityRole="header" style={styles.title}>{market.name}</Text>
          <Text style={styles.info}>{so ? market.desc_so : market.desc_en}</Text>
          <Button icon={<ExternalLink size={18} color={COLORS.black} />} title={so ? "Fur " + market.name : "Open " + market.name}
            onPress={() => void Linking.openURL(url)} />
          <Button variant="outline" icon={<ShoppingBag size={18} color={COLORS.black} />}
            title={so ? "Ka eeg ChinaSuuq" : "Shop the ChinaSuuq catalog"}
            onPress={() => router.push({ pathname: "/search", params: { marketplace: id } })} />
        </FadeIn>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.warmWhite },
  bar: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12 },
  brand: { fontSize: 19, letterSpacing: -0.6, color: COLORS.black, fontFamily: FONTS.bold },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, paddingBottom: 68 },
  body: { width: "100%", maxWidth: 430, alignSelf: "center", alignItems: "center", gap: 12 },
  logo: { width: 72, height: 72, borderRadius: 18 },
  title: { fontSize: 29, fontFamily: FONTS.bold, color: COLORS.black, letterSpacing: -1 },
  info: { textAlign: "center", marginBottom: 12, fontSize: 15, lineHeight: 23, fontFamily: FONTS.regular, color: COLORS.gray600 },
});
