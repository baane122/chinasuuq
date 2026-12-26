import { GlassPressable } from "@/components/ui/Glass";
import { useI18n } from "@/lib/i18n";
import { View, Text, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";

const NOT_FOUND_IMG = require("../assets/icons/storefront.webp");

export default function NotFoundScreen() {
  const router = useRouter();
  const so = useI18n().locale === "so";
  return (
    <View style={styles.container}>
      <Image source={NOT_FOUND_IMG} style={styles.img} contentFit="contain" transition={150} />
      <Text style={styles.title}>{so ? "Bogga lama helin" : "Page not found"}</Text>
      <Text style={styles.sub}>{so ? "Ku noqo bogga hore si aad u sii wadato." : "Return home to keep shopping."}</Text>
      <GlassPressable tone="primary" style={styles.btn} onPress={() => router.replace("/(tabs)/home")}>
        <Text style={styles.btnText}>{so ? "Bogga hore" : "Go home"}</Text>
      </GlassPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite, justifyContent: "center", alignItems: "center", padding: SPACING.xl },
  img: { width: 118, height: 118, marginBottom: SPACING.lg },
  title: { fontSize: 24, fontWeight: "800", color: COLORS.black, fontFamily: FONTS.bold },
  sub: { fontSize: 15, color: COLORS.textSecondary, marginTop: SPACING.sm, marginBottom: SPACING.xxl, fontFamily: FONTS.regular },
  btn: { backgroundColor: COLORS.primary, borderRadius: RADIUS.lg, paddingHorizontal: SPACING.xxl, paddingVertical: SPACING.lg },
  btnText: { color: COLORS.black, fontSize: 16, fontWeight: "700", fontFamily: FONTS.bold },
});