import { Image } from "expo-image";

// The official artwork already includes the ChinaSuuq wordmark.
export const CHINASUUQ_LOGO = require("../../../assets/images/logo.jpg");

export function BrandSignature({ compact = false }: { compact?: boolean }) {
  const width = compact ? 60 : 96;
  return (
    <Image
      accessible
      accessibilityLabel="ChinaSuuq"
      source={CHINASUUQ_LOGO}
      contentFit="contain"
      style={{ width, height: Math.round(width * 1142 / 1280), flexShrink: 0 }}
    />
  );
}
