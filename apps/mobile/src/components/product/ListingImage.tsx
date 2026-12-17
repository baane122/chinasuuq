import { useMemo, useState, type ReactNode } from "react";
import type { ImageStyle, StyleProp } from "react-native";
import { Image } from "expo-image";
import { listingMedia, type ListingMedia } from "@/lib/somaliaPicks";
import { useI18n } from "@/lib/i18n";

// Cards try other supplier photos before showing a local reference image.
export function useListingImage(product: ListingMedia, extraUri?: string | null, extraTitle?: string) {
  const { photos, pick } = useMemo(() => listingMedia(product, extraUri, extraTitle), [product, extraUri, extraTitle]);
  const [failed, setFailed] = useState<readonly string[]>([]);
  const uri = photos.find(candidate => !failed.includes(candidate));
  return {
    uri, sample: uri ? undefined : pick?.image, photoCount: photos.length,
    onError: () => { if (uri) setFailed(prev => prev.includes(uri) ? prev : [...prev, uri]); },
  };
}

export function ListingImage({ product, style, children }: {
  product: ListingMedia;
  style: StyleProp<ImageStyle>;
  children: ReactNode;
}) {
  const { uri, sample, onError } = useListingImage(product);
  const so = useI18n().locale === "so";
  if (!uri && !sample) return <>{children}</>;
  return <Image source={uri ? { uri } : sample} style={style} contentFit="cover"
    accessibilityLabel={sample ? (so ? "Sawir tusaale ah" : "Illustrative image") : undefined}
    cachePolicy="memory-disk" transition={120} onError={onError} />;
}
