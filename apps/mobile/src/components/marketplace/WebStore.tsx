import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { ExternalLink, ShoppingBag } from "lucide-react-native";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FadeIn } from "@/components/animations/FadeIn";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { useI18n } from "@/lib/i18n";
import { getStaffMarketplace, type MarketplaceId } from "@/lib/staffMarketplaceCatalog";
import { isMarket } from "@/lib/marketApi";
import { COLORS, FONTS } from "@/lib/theme";

// Staff-only web fallback: React Native WebView is a native renderer.
// No customer search route imports this component.
export function WebStore({ id, url }: { id: MarketplaceId; url: string }) {
  const market = getStaffMarketplace(id);
  const so = useI18n().locale === "so";
  const router = useRouter();
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.bar}><BackButton fallback="/staff/marketplaces" /><Text style={styles.brand}>ChinaSuuq</Text></View>
      <ScrollView contentContainerStyle={styles.content}>
        <FadeIn style={styles.body}>
          <Image source={market.icon} style={styles.logo} contentFit="contain" />
          <Text accessibilityRole="header" style={styles.title}>{market.name}</Text>
          <Text style={styles.info}>{so ? "Qalabka shaqaalaha ee hubinta alaab-qeybiyaha." : "Staff supplier verification workspace."}</Text>
          <Button icon={<ExternalLink size={18} color={COLORS.black} />} title={so ? "Fur " + market.name : "Open " + market.name}
            onPress={() => void Linking.openURL(url)} />
          <Button variant="outline" icon={<ShoppingBag size={18} color={COLORS.black} />}
            title={so ? "Ka eeg ChinaSuuq" : "Shop the ChinaSuuq catalog"}
            onPress={() => router.push({ pathname: "/search", params: isMarket(id) ? { marketplace: id } : {} })} />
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
