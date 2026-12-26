import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { FadeIn } from "@/components/animations/FadeIn";
import { FONTS, COLORS } from "@/lib/theme";

// Local cutouts keep the account pages available even with poor connectivity.
export const accountArt = {
  address: require("../../../assets/icons/address.webp"),
  order: require("../../../assets/icons/orders.webp"),
  saved: require("../../../assets/icons/wishlist.webp"),
  wallet: require("../../../assets/icons/payment.webp"),
  person: require("../../../assets/icons/profile.webp"),
  notifications: require("../../../assets/icons/notifications.webp"),
  preferences: require("../../../assets/icons/settings.webp"),
  invitation: require("../../../assets/icons/invite.webp"),
  security: require("../../../assets/icons/security.webp"),
  help: require("../../../assets/icons/support.webp"),
  delivery: require("../../../assets/icons/delivery.webp"),
  shipping: require("../../../assets/icons/sea.webp"),
  returns: require("../../../assets/icons/packaging.webp"),
  privacy: require("../../../assets/icons/lock.webp"),
  receipt: require("../../../assets/icons/receipt.webp"),
  shop: require("../../../assets/icons/storefront.webp"),
  logo: require("../../../assets/brand/logo_mark.webp"),
  air: require("../../../assets/icons/air.webp"),
  orbit: require("../../../assets/hargeisa/orbit.webp"),
} as const;

type Props = {
  art: keyof typeof accountArt;
  title: string;
  detail?: string;
  compact?: boolean;
};

export function ProfileIntro({ art, title, detail, compact }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const slim = compact || width < 360 || fontScale > 1.16;
  const size = slim ? 64 : width > 600 ? 108 : 90;
  return (
    <LinearGradient
      colors={["#FFF8EF", "#FFEAD6", "#FFC795"]}
      start={{ x: 0.08, y: 0 }}
      end={{ x: 1, y: 0.8 }}
      style={[s.frame, slim && s.slim]}
    >
      <View pointerEvents="none" style={s.glow} />
      <View pointerEvents="none" style={s.orbit} />
      <View style={s.copy}>
        <Text style={[s.title, slim && s.slimTitle]} accessibilityRole="header">
          {title}
        </Text>
        {!!detail && <Text style={s.detail}>{detail}</Text>}
      </View>
      <FadeIn fromY={5} duration={300} style={{ width: size, height: size }}>
        <Image
          accessible={false}
          source={accountArt[art]}
          contentFit="contain"
          style={StyleSheet.absoluteFill}
        />
      </FadeIn>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  frame: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#FFDBBA",
    borderRadius: 24,
    paddingVertical: 12,
    paddingLeft: 19,
    paddingRight: 12,
    gap: 10,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  slim: { paddingVertical: 10, paddingLeft: 15, borderRadius: 20 },
  copy: { flex: 1, gap: 6, paddingVertical: 4 },
  title: { fontFamily: FONTS.bold, fontSize: 21, letterSpacing: -0.7, color: COLORS.black },
  slimTitle: { fontSize: 18, letterSpacing: -0.5 },
  detail: { fontFamily: FONTS.medium, fontSize: 13, lineHeight: 19, color: "#71452A" },
  glow: {
    position: "absolute",
    right: -40,
    top: -56,
    width: 175,
    height: 175,
    borderRadius: 88,
    backgroundColor: "#FFFFFF38",
    borderWidth: 1,
    borderColor: "#FFFFFFA6",
  },
  orbit: {
    position: "absolute",
    right: -51,
    top: 13,
    width: 188,
    height: 85,
    borderRadius: 100,
    borderWidth: 1,
    borderColor: "#FFFFFFA3",
    transform: [{ rotate: "-31deg" }],
  },
});
