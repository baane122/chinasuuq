import React, { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { Maximize2, Play, ZoomIn } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { useI18n } from "@/lib/i18n";
import { GlassFace, GlassPressable } from "@/components/ui/Glass";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { COLORS, FONTS } from "@/lib/theme";
import GalleryZoomModal from "./GalleryZoomModal";

type Props = {
  images: string[];
  title?: string;
  illustration?: number;
  pickId?: string;
  videoUrl?: string | null;
  selectedPhoto?: string;
  inset?: boolean;
};

type Slide = { source: string | number; label?: string };
const step = 65;
const thumbSize = 56;
const noPhoto = require("../../../assets/hargeisa/icons-packaging.webp");
const supplemental: Record<string, number[]> = {
  "pick-led-strip": [
    require("../../../assets/details/led-room.webp"),
    require("../../../assets/details/led-macro.webp"),
  ],
};
const imageSource = (source: string | number) => (typeof source === "string" ? { uri: source } : source);

// Catalogue illustrations stay local to the detail view, never in supplier images,
// the buyer's selected variant, outgoing order records or supplier confirmations.
export default function ImageCarousel({
  images,
  title,
  videoUrl,
  illustration,
  pickId,
  selectedPhoto,
  inset = true,
}: Props) {
  const so = useI18n().locale === "so";
  const reduced = usePrefersReduceMotion();
  const { width, height } = useWindowDimensions();
  const [span, setSpan] = useState(Math.min(width, 650) - 32);
  const [current, setCurrent] = useState<Slide["source"] | null>(null);
  const [loaded, setLoaded] = useState<Set<Slide["source"]>>(new Set());
  const [zoom, setZoom] = useState<number | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const thumbs = useRef<FlatList<Slide>>(null);
  const slides = useMemo(() => {
    const unique = new Set(images.filter((uri) => uri && !failed.has(uri)));
    const entries: Slide[] = Array.from(unique, (source) => ({ source }));
    const label = so ? "Sawir tusaale ah" : "Illustration";
    if (entries.length === 0 && illustration) entries.push({ source: illustration, label });
    for (const source of supplemental[pickId ?? ""] ?? []) entries.push({ source, label });
    return entries;
  }, [images, illustration, failed, pickId, so]);

  const frame = {
    width: span,
    height: Math.min(span, Math.max(194, height * (slides.length > 1 ? 0.369 : 0.415))),
  };
  // A supplier may return the cover first, then insert more photos. Keep
  // the current photo in view if a neighbour disappears or the list changes.
  const active = Math.max(0, slides.findIndex(slide => slide.source === current));
  const changePage = useCallback(
    (page: number, animate = true) => {
      setCurrent(slides[page]?.source ?? null);
      pager.current?.scrollTo({ x: page * span, animated: animate && !reduced });
    },
    [span, reduced, slides],
  );
  const previous = useRef({ span, slides });
  useEffect(() => {
    const last = previous.current;
    const changed = last.span !== span || last.slides.length !== slides.length ||
      slides.some((slide, i) => slide.source !== last.slides[i]?.source);
    if (changed) changePage(active, false);
    previous.current = { span, slides };
  }, [slides, span, active, changePage]);
  useEffect(() => {
    if (!selectedPhoto) return;
    const next = slides.findIndex((s) => s.source === selectedPhoto);
    if (next >= 0) changePage(next, false);
  }, [selectedPhoto, slides, changePage]);
  useEffect(() => {
    if (slides.length > 1)
      thumbs.current?.scrollToOffset({
        offset: Math.max(0, step * active - (span - thumbSize) / 2),
        animated: !reduced,
      });
  }, [active, span, reduced, slides.length]);

  const failedPhoto = (source: string | number) => {
    if (typeof source === "string")
      setFailed((prev) => (prev.has(source) ? prev : new Set(prev).add(source)));
  };
  const viewVideo = async () => {
    if (!videoUrl) return;
    try {
      await Linking.openURL(videoUrl);
    } catch {
      Alert.alert(so ? "Fiidiyowga lama furi karo" : "Couldn’t open this video");
    }
  };
  const picture = slides[active];
  const canPlay = !!videoUrl && /^https?:\/\//i.test(videoUrl);

  return (
    <View style={inset && s.inset}>
      <View
        style={s.stage}
        onLayout={({ nativeEvent: e }) => {
          if (e.layout.width > 0) setSpan(e.layout.width);
        }}
      >
        {picture ? (
          <ScrollView
            ref={pager}
            style={{ height: frame.height }}
            contentContainerStyle={{ height: frame.height }}
            horizontal
            directionalLockEnabled
            nestedScrollEnabled
            scrollEnabled={slides.length > 1}
            pagingEnabled
            bounces={slides.length > 1}
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={32}
            decelerationRate="fast"
            onScroll={({ nativeEvent: e }) => {
              const index = Math.round(e.contentOffset.x / (e.layoutMeasurement.width || span));
              if (slides[index] && index !== active) setCurrent(slides[index].source);
            }}
          >
            {slides.map(({ source, label }, i) => (
              <Pressable
                key={typeof source === "string" ? source : "local-" + i}
                style={frame}
                accessibilityRole="button"
                accessibilityLabel={[label, so ? "Weynee sawirka" : "Enlarge photo", (i + 1) + "/" + slides.length, title]
                  .filter(Boolean)
                  .join(" ")}
                onPress={() => {
                  Haptics.selectionAsync();
                  setZoom(i);
                }}
              >
                {i === active && !loaded.has(source) && (
                  <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.empty]}>
                    <ActivityIndicator color={COLORS.primaryDark} accessibilityLabel={so ? "Sawirka waa la soo dejinayaa" : "Loading photo"} />
                  </View>
                )}
                {Math.abs(i - active) <= 1 && (
                  <Image
                    source={imageSource(source)}
                    contentFit={label && i>0 && span < frame.height * 1.3 ? "cover" : "contain"}
                    cachePolicy="memory-disk"
                    priority={i === active ? "high" : "normal"}
                    allowDownscaling
                    transition={reduced ? 0 : { duration: 130, skipOnCacheHit: "all" }}
                    recyclingKey={String(source)}
                    onLoad={() => setLoaded(prev => prev.has(source) ? prev : new Set(prev).add(source))}
                    style={StyleSheet.absoluteFill}
                    onError={() => failedPhoto(source)}
                  />
                )}
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <View style={[frame, s.empty, !!title && { height: 156 }]}>
            <Image source={noPhoto} style={{ width: 70, height: 70 }} contentFit="contain" />
            <Text style={s.emptyText}>{so ? "Sawir ma jiro" : "Photo unavailable"}</Text>
            {failed.size > 0 && (
              <Pressable accessibilityRole="button" onPress={() => setFailed(new Set())} style={s.retry}>
                <Text style={s.retryText}>{so ? "Isku day mar kale" : "Retry photos"}</Text>
              </Pressable>
            )}
          </View>
        )}
        {!!picture?.label && (
          <View pointerEvents="none" style={s.label}>
            <GlassFace radius={18} />
            <Text style={s.labelText}>{picture.label}</Text>
          </View>
        )}
        {!!picture && (
          <View pointerEvents="none" style={s.counter}>
            <GlassFace radius={22} tone="dark" />
            {slides.length > 1 ? (
              <>
                <Maximize2 size={15} color={COLORS.white} />
                <Text style={s.counterText}>
                  {active + 1} / {slides.length}
                </Text>
              </>
            ) : (
              <ZoomIn size={19} color={COLORS.white} />
            )}
          </View>
        )}
        {canPlay && (
          <GlassPressable
            style={s.video}
            onPress={viewVideo}
            accessibilityLabel={so ? "Daawo fiidiyowga" : "Play video"}
          >
            <Play size={15} fill={COLORS.black} color={COLORS.black} />
            <Text style={s.labelText}>{so ? "Fiidiyow" : "Video"}</Text>
          </GlassPressable>
        )}
      </View>
      {slides.length > 1 && (
        <FlatList
          horizontal
          extraData={active}
          ref={thumbs}
          data={slides}
          style={s.thumbRail}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.thumbRow}
          keyExtractor={({ source }, i) => (typeof source === "string" ? source : "local-" + i)}
          getItemLayout={(_, index) => ({ length: step, offset: index * step, index })}
          initialNumToRender={7}
          maxToRenderPerBatch={6}
          windowSize={3}
          renderItem={({ item, index: i }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active === i }}
              accessibilityLabel={[item.label, so ? "Sawir" : "Photo", i + 1].filter(Boolean).join(" ")}
              onPress={() => {
                Haptics.selectionAsync();
                changePage(i, Math.abs(i - active) === 1);
              }}
              style={[s.thumb, active === i && s.highlight]}
            >
              <Image
                source={imageSource(item.source)}
                style={s.thumbImage}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={String(item.source)}
                priority="low"
                allowDownscaling
                enforceEarlyResizing
                transition={reduced ? 0 : 120}
                onError={() => failedPhoto(item.source)}
              />
            </Pressable>
          )}
        />
      )}
      {zoom !== null && !!slides.length && (
        <GalleryZoomModal
          visible
          images={slides.map((s) => s.source)}
          labels={slides.map((s) => s.label)}
          initialIndex={Math.min(zoom, slides.length - 1)}
          onClose={(last) => {
            setZoom(null);
            // The web modal restores focus to its original opener during unmount.
            // Set the pager position after focus restoration to keep the last photo.
            if (last != null) requestAnimationFrame(() => {
              if (pager.current) changePage(Math.min(last, slides.length - 1), false);
            });
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  inset: { paddingHorizontal: 16, paddingTop: 2 },
  stage: { overflow: "hidden", borderRadius: 26, backgroundColor: "#F6F3ED" },
  label: {
    position: "absolute",
    left: 12,
    bottom: 12,
    backgroundColor: "#FFFFFFE8",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 18,
    maxWidth: "65%",
  },
  labelText: { fontFamily: FONTS.semibold, fontSize: 12, color: COLORS.black, flexShrink: 1 },
  counter: {
    position: "absolute",
    right: 12,
    bottom: 12,
    backgroundColor: "#231B15BC",
    borderRadius: 22,
    paddingHorizontal: 12,
    minHeight: 36,
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  counterText: {
    fontFamily: FONTS.semibold,
    fontSize: 12,
    color: COLORS.white,
    fontVariant: ["tabular-nums"],
  },
  video: {
    position: "absolute",
    top: 12,
    left: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 15,
    gap: 6,
    borderRadius: 25,
  },
  empty: { alignItems: "center", justifyContent: "center", gap: 9 },
  retry: { minHeight: 44, paddingHorizontal: 18, justifyContent: "center" },
  retryText: { fontFamily: FONTS.semibold, color: COLORS.primaryDark, fontSize: 14 },
  emptyText: { fontFamily: FONTS.medium, fontSize: 13, color: COLORS.textSecondary },
  thumbRail: { marginTop: 10, maxHeight: thumbSize },
  thumbRow: { alignItems: "center", justifyContent: "center", gap: step - thumbSize, flexGrow: 1 },
  thumb: {
    width: thumbSize,
    height: thumbSize,
    borderRadius: 16,
    backgroundColor: COLORS.white,
    padding: 2,
    borderColor: COLORS.border,
    borderWidth: 1.5,
  },
  highlight: { borderColor: COLORS.primary, borderWidth: 2 },
  thumbImage: { flex: 1, width: "100%", borderRadius: 12, backgroundColor: COLORS.gray100 },
});
