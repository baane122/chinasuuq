import { GlassPressable } from "@/components/ui/Glass";
import { SITE_URL } from "@/lib/constants";
import { useState } from "react";
import { ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Share2 } from "lucide-react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { FadeIn } from "@/components/animations/FadeIn";
import { useI18n } from "@/lib/i18n";
import { COLORS, FONTS } from "@/lib/theme";

const artwork = require("../../assets/icons/invite.webp");

export default function ReferralScreen() {
  const { locale } = useI18n();
  const so = locale === "so";
  const [failed, setFailed] = useState(false);
  const description = so ? "Ka dalbo Shiinaha oo Soomaaliya ku hel adigoo adeegsanaya ChinaSuuq."
    : "Shop from China and get your order delivered to Somalia with ChinaSuuq.";
  const invite = `${description}\n\nAndroid · ${SITE_URL}/app/chinasuuq.apk\nWeb · ${SITE_URL}`;
  const share = async () => {
    setFailed(false);
    try {
      await Share.share({ message: invite });
    } catch {
      setFailed(true);
    }
  };
  return (
    <SafeAreaView style={styles.screen}>
      <ScreenHeader>{so ? "Casuum saaxiib" : "Invite friends"}</ScreenHeader>
      <ScrollView contentContainerStyle={styles.content}>
          <FadeIn style={styles.body}>
            <Image source={artwork} style={styles.art} contentFit="contain" />
            <Text style={styles.title}>{so ? "La wadaag ChinaSuuq" : "Share ChinaSuuq"}</Text>
            <Text selectable style={styles.detail}>{invite}</Text>
            <GlassPressable tone="primary" accessibilityRole="button" onPress={share} style={({pressed}) => [styles.share, pressed && {opacity: 0.8}]}>
              <Share2 size={19} color={COLORS.black} />
              <Text style={styles.label}>{so ? "La wadaag" : "Share invitation"}</Text>
            </GlassPressable>
            {failed && <Text accessibilityRole="alert" style={styles.detail}>
              {so ? "Taabo oo hay qoraalka si aad u koobiyayso." : "Sharing is unavailable. Press and hold the text to copy it."}
            </Text>}
          </FadeIn>
        </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.warmWhite },
  content: { flexGrow: 1, justifyContent: "center", padding: 24, paddingBottom: 56 },
  body: { width: "100%", maxWidth: 440, alignSelf: "center", alignItems: "center", gap: 14 },
  art: { width: 152, height: 152, borderRadius: 24 },
  title: { fontSize: 25, fontFamily: FONTS.bold, letterSpacing: -0.7, color: COLORS.black },
  detail: { fontSize: 14, lineHeight: 21, fontFamily: FONTS.regular, color: COLORS.textSecondary, textAlign: "center" },
  share: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center", backgroundColor: COLORS.primary, borderRadius: 15, minHeight: 50, width: "100%" },
  label: { fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.black },
});
