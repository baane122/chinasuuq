import React, { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { Heart, Maximize, Package } from "lucide-react-native";
import GalleryZoomModal from "@/components/product/GalleryZoomModal";
import { COLORS, SPACING, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { useI18n } from "@/lib/i18n";

interface Props {
  images: string[];
  aspectRatio: number;
  title: string;
  saved: boolean;
  saving: boolean;
  onSave: () => void;
  onOpen: () => void;
}

// Only the small, bounded Popular picks shelf mounts a swipeable strip.
// Other product grids remain single-image virtualized cells.
export default function PickGallery({ images, aspectRatio, title, saved, saving, onSave, onOpen }: Props) {
  const { locale } = useI18n();
  const so = locale === "so";
  const reduce = usePrefersReduceMotion();
  const window = useWindowDimensions();
  const [width, setWidth] = useState((window.width - 2 * SPACING.lg) * 0.485);
  // A horizontal ScrollView needs a definite cross-axis size on web and native.
  const height = width / aspectRatio;
  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const gallery = images.filter((url) => !failed.includes(url));
  const slides = gallery.slice(0, 3);
  const active = Math.max(0, Math.min(current, slides.length - 1));
  const page = useRef(active);
  page.current = active;

  // Re-align a changed card width (rotation, split screen) or shorter strip.
  useEffect(() => {
    scroll.current?.scrollTo({ x: width * page.current, animated: false });
  }, [width, slides.length]);

  const go = (index: number) => {
    setCurrent(index);
    scroll.current?.scrollTo({ x: width * index, animated: !reduce });
  };

  return (
    <View style={{ width: "100%", height }}
      onLayout={(event) => {
        const measured = event.nativeEvent.layout.width;
        if (measured > 0) setWidth(measured);
      }}>
      {slides.length ? (
        <ScrollView
          ref={scroll}
          style={{ height }}
          contentContainerStyle={{ height }}
          horizontal
          pagingEnabled
          directionalLockEnabled
          nestedScrollEnabled
          scrollEnabled={slides.length > 1}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={32}
          onScroll={(event) => {
            const index = Math.round(event.nativeEvent.contentOffset.x / width);
            if (index >= 0 && index < slides.length && page.current !== index) setCurrent(index);
          }}
        >
          {slides.map((uri, index) => (
            <TouchableOpacity key={uri} style={{ width, height }} activeOpacity={0.93}
              accessibilityRole="button" accessibilityLabel={[title, (index + 1) + "/" + gallery.length].join(", ")}
              onPress={onOpen} onLongPress={() => setZoom(index)}>
              <Image
                source={{ uri }} style={styles.photo} contentFit="cover" recyclingKey={uri}
                cachePolicy="memory-disk" transition={reduce ? 0 : 130}
                onError={() => setFailed((previous) => previous.includes(uri) ? previous : [...previous, uri])}
              />
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : (
        <TouchableOpacity style={styles.missing} onPress={onOpen} accessibilityRole="button">
          <Package size={23} color={COLORS.primaryDark} />
          <Text style={styles.caption}>{so ? "Sawir ma jiro" : "No photo yet"}</Text>
        </TouchableOpacity>
      )}

      {!!slides.length && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={[so ? "Weynee sawirka" : "Enlarge photo", title].join(", ")}
          onPress={() => setZoom(active)}
          style={[styles.control, styles.expand]}
        >
          <View style={styles.circle}><Maximize color={COLORS.black} size={16} strokeWidth={2} /></View>
        </TouchableOpacity>
      )}
      <TouchableOpacity
        accessibilityRole="button" accessibilityState={{ selected: saved, disabled: saving }}
        accessibilityLabel={[saved ? (so ? "Ka saar kaydka" : "Remove from saved") :
          (so ? "Kaydi" : "Save product"), title].join(", ")}
        disabled={saving} onPress={onSave} style={[styles.control, styles.heart]}
      >
        <View style={[styles.circle, saving && styles.busy]}>
          <Heart size={18} color={saved ? COLORS.primary : COLORS.black} fill={saved ? COLORS.primary : "none"} />
        </View>
      </TouchableOpacity>
      {slides.length > 1 && (
        <View style={styles.dots}>
          {slides.map((uri, index) => (
            <TouchableOpacity key={uri} style={styles.dotTarget} accessibilityRole="button"
              accessibilityState={{ selected: index === active }}
              accessibilityLabel={(so ? "Sawir " : "Photo ") + (index + 1)}
              onPress={() => go(index)}>
              <View style={[styles.dot, active === index && styles.selectedDot]} />
            </TouchableOpacity>
          ))}
        </View>
      )}
      {zoom !== null && gallery.length > 0 && (
        <GalleryZoomModal visible images={gallery} initialIndex={Math.min(zoom, gallery.length - 1)}
          onClose={() => setZoom(null)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { height: "100%", width: "100%" },
  missing: { flex: 1, justifyContent: "center", alignItems: "center", gap: 5, backgroundColor: COLORS.primaryBg },
  caption: { fontFamily: FONTS.medium, color: COLORS.textMuted, fontSize: 11 },
  control: { position: "absolute", top: 2, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  expand: { left: 2 },
  heart: { right: 2 },
  circle: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 16,
    backgroundColor: COLORS.white, shadowColor: COLORS.black, shadowOpacity: 0.09,
    shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  busy: { opacity: 0.56 },
  dots: { position: "absolute", bottom: 1, left: 2, flexDirection: "row" },
  dotTarget: { width: 24, height: 34, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: 5, borderColor: "#FFFFFFCC", borderWidth: 1,
    backgroundColor: "#31271E66" },
  selectedDot: { width: 16, backgroundColor: COLORS.primary },
});
