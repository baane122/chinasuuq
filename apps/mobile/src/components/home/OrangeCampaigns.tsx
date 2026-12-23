import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { ArrowRight, Pause, Plane, Play, ScanLine } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";

import { bannerText, type Banner, type MobileHome } from "@/api/mobileHome";

const photos = {
  shopper: require("../../../assets/hargeisa/shopper.webp"),
  recipient: require("../../../assets/hargeisa/recipient.webp"),
  friends: require("../../../assets/hargeisa/friends.webp"),
};
const tones = {
  orange: ["#ff6804", "#ff7504", "#ffac37"],
  peach: ["#ffdfc2", "#ffe6d2", "#ffbc88"],
  ink: ["#181513", "#2b2421", "#614136"],
} as const;
const ease = Easing.inOut(Easing.sin);

function Slide({
  slide,
  width,
  height,
  active,
  animate,
  city,
  so,
}: {
  slide: Banner;
  width: number;
  height: number;
  active: boolean;
  animate: boolean;
  city: string;
  so: boolean;
}) {
  const router = useRouter();
  const pulse = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(1)).current;
  const [one, two, button] = bannerText(slide, so, city);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const custom = slide.image !== failedImage ? slide.image : null;
  const friends = slide.art === "friends";
  const searchPhoto = slide.action === "photo";
  const colors = tones[slide.tone];
  const titleColor = slide.tone === "peach" ? "#231d19" : "#fff";
  // Both headlines share one size. Native fitting handles wide glyphs and profile cities.
  const titleWidth = Math.max(4.55, Math.max(one.length, two.length) * 0.51);
  const size = Math.min(height * 0.151, (width * (friends ? 0.407 : 0.42)) / titleWidth);
  const move = (start: number, end: number) =>
    pulse.interpolate({ inputRange: [0, 1], outputRange: [start, end] });
  useEffect(() => {
    if (!active || !animate) {
      pulse.setValue(0);
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    const arrival = Animated.timing(enter, {
      toValue: 1,
      duration: 470,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    const wave = Animated.loop(
      Animated.sequence(
        [1, 0].map((toValue) =>
          Animated.timing(pulse, {
            toValue,
            duration: 2000,
            easing: ease,
            useNativeDriver: true,
            isInteraction: false,
          }),
        ),
      ),
    );
    arrival.start();
    wave.start();
    return () => {
      arrival.stop();
      wave.stop();
    };
  }, [active, animate, pulse, enter]);

  const open = () => {
    switch (slide.action) {
      case "markets": return router.push("/(tabs)/markets");
      case "categories": return router.push("/(tabs)/categories");
      case "basket": return router.push("/(tabs)/basket");
      case "photo": return router.push({ pathname: "/search", params: { photo: "1" } });
      case "search": return router.push("/search");
      default: return router.push({ pathname: "/search", params: { marketplace: slide.action } });
    }
  };
  return (
    <TouchableOpacity
      style={{ width, height, overflow: "hidden" }}
      activeOpacity={0.94}
      accessible={active}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "yes" : "no-hide-descendants"}
      accessibilityRole="button"
      accessibilityLabel={[one, two, button].join(" ")}
      onPress={open}
    >
      <LinearGradient
        colors={colors}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.42 }}
      />
      <Animated.View
        style={[
          styles.sun,
          {
            width: height * 1.13,
            height: height * 1.13,
            borderRadius: height,
            top: height * 0.04,
            left: width * 0.76 - height * 0.565,
            borderWidth: height * 0.077,
            transform: [{ scale: move(1, 1.12) }],
          },
        ]}
      />
      <Animated.View
        style={[StyleSheet.absoluteFill, { transform: [{ translateY: move(1, -height * 0.04) }] }]}
      >
        <Svg width="100%" height="100%" viewBox="0 0 500 250" preserveAspectRatio="none">
          <Path
            d="M-28 235C135 186 188 328 340 159S522 -12 556 19"
            stroke="#ffd56b"
            strokeOpacity=".27"
            strokeWidth="53"
            fill="none"
          />
          <Path
            d="M-28 223C140 184 200 341 340 181S515 -6 566 19"
            stroke="#fff5cc"
            strokeOpacity=".40"
            strokeWidth="1"
            fill="none"
          />
          <Path
            d="M-4 265C172 271 392 82 514 8"
            stroke="#fff1b5"
            strokeOpacity=".18"
            strokeWidth="30"
            fill="none"
          />
          <Path d="M40 257Q158 239 224 174" stroke="#fff3c7" strokeWidth="1.2" fill="none" />
        </Svg>
      </Animated.View>
      <Animated.View
        style={[
          styles.subject,
          {
            width: custom ? width / 2 : friends ? width * 0.53 : height * 1.01,
            height: custom ? height : height * 0.962,
            bottom: custom ? 0 : -1,
            right: custom || friends ? 0 : width * 0.24 - height * 0.505,
            transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          },
        ]}
      >
        <Image
          style={StyleSheet.absoluteFill}
          key={custom ?? slide.art}
          source={custom ? { uri: custom } : photos[slide.art]}
          contentFit={custom || friends ? "cover" : "contain"}
          contentPosition={custom ? "center" : friends ? "top center" : "bottom center"}
          cachePolicy="memory-disk"
          onError={custom ? () => setFailedImage(custom) : undefined}
          transition={0}
        />
        {custom && (
          <LinearGradient
            colors={[colors[1], colors[1] + "00"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 0.27, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        )}
      </Animated.View>
      <Animated.View
        style={{
          position: "absolute",
          left: "49%",
          top: "10%",
          opacity: move(0.62, 1),
          transform: [{ scale: move(0.86, 1.18) }],
        }}
      >
        <Svg width={height * 0.095} height={height * 0.095} viewBox="0 0 26 26">
          <Path
            fill="#fff3c5"
            d="M14 0 Q14 10 24 10 Q14 11 14 21 Q13 11 4 10 Q13 10 14 0 M4 15L5 18L8 19L5 20L4 23L3 20L0 19L3 18Z"
          />
        </Svg>
      </Animated.View>
      {custom ? null : friends ? (
        <Animated.View
          style={[
            styles.tryBag,
            {
              width: height * 0.18,
              height: height * 0.18,
              transform: [{ rotate: "-9deg" }, { translateY: move(0, -5) }],
            },
          ]}
        >
          <Image
            style={StyleSheet.absoluteFill}
            source={require("../../../assets/hargeisa/icons-fashion.webp")}
            contentFit="contain"
          />
        </Animated.View>
      ) : (
        <View style={styles.flight}>
          <Svg width="100%" height="100%" viewBox="0 0 120 63" preserveAspectRatio="none">
            <Path
              d="M3 61C42 48 48 21 32 24S40 65 106 12"
              stroke="#fff8dd"
              strokeWidth="1.5"
              strokeDasharray="2 5"
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              right: 0,
              transform: [{ translateX: move(-2, 2) }, { translateY: move(2, -3) }],
            }}
          >
            <Plane size={height * 0.09} strokeWidth={1.2} color="white" fill="white" />
          </Animated.View>
        </View>
      )}
      <Animated.View
        style={[
          styles.copy,
          { transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
        ]}
      >
        {[one, two].map((line, i) => (
          <Text
            key={i}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.1}
            style={[
              styles.title,
              { color: titleColor, fontSize: size, lineHeight: Math.round(size * 1.11), letterSpacing: -size * 0.049 },
            ]}
          >
            {line}
          </Text>
        ))}
        <View
          style={[
            styles.action,
            {
              minHeight: Math.max(29, height * 0.19),
              paddingHorizontal: height * 0.075,
              marginTop: height * 0.077,
            },
          ]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.15}
            style={[styles.actionText, { fontSize: Math.min(16, height * 0.068) }]}
          >
            {button}
          </Text>
          {searchPhoto ? (
            <ScanLine size={height * 0.085} color={COLORS.primary} />
          ) : (
            <ArrowRight size={height * 0.085} color={COLORS.primary} />
          )}
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

export const OrangeCampaigns = memo(function OrangeCampaigns({
  campaigns,
  so,
  city,
  visible,
}: {
  campaigns: MobileHome;
  so: boolean;
  city?: string | null;
  visible: boolean;
}) {
  const { slides, autoplay, rotationSeconds } = campaigns;
  const { width: screen } = useWindowDimensions();
  const width = Math.min(878, Math.max(1, screen - 32));
  const height = Math.round(Math.min(width / 1.98, 310));
  const place = city?.trim();
  const destination = !place
    ? "Hargeisa"
    : /^[\p{L} -]{2,12}$/u.test(place)
      ? place
      : so
        ? "Soomaaliya"
        : "Somalia";
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const [selected, setSelected] = useState(0);
  const current = selected < slides.length ? selected : 0;
  const order = slides.map((slide) => slide.id).join("|");
  const [paused, setPaused] = useState(false);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [reader, setReader] = useState(false);
  const [dragging, setDragging] = useState(false);
  const reduce = usePrefersReduceMotion();
  const play = autoplay && !paused && !reduce && !reader && visible && focused && foreground && !dragging;
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    let mounted = true;
    const app = AppState.addEventListener("change", (s) => setForeground(s === "active"));
    // React Native Web reports true for every user. On web the browser's
    // reduced-motion preference and the explicit pause button control rotation.
    if (Platform.OS === "web") return () => app.remove();
    const voice = AccessibilityInfo.addEventListener("screenReaderChanged", setReader);
    AccessibilityInfo.isScreenReaderEnabled()
      .then((v) => {
        if (mounted) setReader(v);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      app.remove();
      voice.remove();
    };
  }, []);
  useEffect(() => {
    setSelected(0);
    setDragging(false);
    pager.current?.scrollTo({ x: 0, animated: false });
  }, [order]);
  const go = useCallback(
    (next: number) => {
      pager.current?.scrollTo({ x: next * width, animated: !reduce && !reader });
      setSelected(next);
    },
    [width, reduce, reader],
  );
  useEffect(() => {
    if (!play || slides.length < 2) return;
    const timer = setTimeout(() => go((current + 1) % slides.length), rotationSeconds * 1000);
    return () => clearTimeout(timer);
  }, [play, current, go, slides.length, rotationSeconds]);
  return (
    <View style={[styles.frame, { width, height }]}>
      <ScrollView
        horizontal
        ref={pager}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={() => pager.current?.scrollTo({ x: current * width, animated: false })}
        onScrollBeginDrag={() => setDragging(true)}
        onScrollEndDrag={() => setDragging(false)}
        onMomentumScrollEnd={(e) => {
          setDragging(false);
          setSelected(
            Math.min(slides.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))),
          );
        }}
      >
        {slides.map((slide, i) => (
          <Slide
            key={slide.id}
            width={width}
            height={height}
            slide={slide}
            active={current === i}
            animate={play}
            city={destination}
            so={so}
          />
        ))}
      </ScrollView>
      {slides.length > 1 && <View style={styles.dots}>
        {slides.map((slide, i) => (
          <TouchableOpacity
            key={slide.id}
            accessibilityRole="button"
            accessibilityLabel={(so ? "Bogga " : "Banner ") + (i + 1)}
            accessibilityState={{ selected: i === current }}
            onPress={() => go(i)}
            style={styles.dotButton}
          >
            <View style={[
              styles.dot,
              i === current && styles.chosen,
              slides[current]?.tone === "peach" && { backgroundColor: i === current ? "#231d19" : "#231d1970" },
            ]} />
          </TouchableOpacity>
        ))}
      </View>}
      {autoplay && !reader && !reduce && (
        <TouchableOpacity
          onPress={() => setPaused((v) => !v)}
          style={styles.toggle}
          accessibilityRole="button"
          accessibilityLabel={paused ? (so ? "Daar" : "Play banners") : so ? "Haki" : "Pause banners"}
        >
          {paused ? (
            <Play size={14} color="#513522" fill="#513522" />
          ) : (
            <Pause size={14} color="#513522" fill="#513522" />
          )}
        </TouchableOpacity>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { alignSelf: "center", overflow: "hidden", borderRadius: 22, backgroundColor: "#ff7005" },
  sun: { position: "absolute", backgroundColor: "#ffce6855", borderColor: "#ffe0a04d" },
  subject: { position: "absolute" },
  copy: {
    position: "absolute",
    left: "5.7%",
    width: "43%",
    top: "4%",
    bottom: "10%",
    justifyContent: "center",
    alignItems: "flex-start",
  },
  title: { fontFamily: FONTS.bold, color: "#fff", width: "100%", includeFontPadding: false },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "white",
    borderRadius: 40,
    maxWidth: "100%",
  },
  actionText: { fontFamily: FONTS.bold, color: COLORS.black, flexShrink: 1, includeFontPadding: false },
  tryBag: { position: "absolute", bottom: "5%", left: "43%", backgroundColor: "white", borderRadius: 8 },
  flight: { position: "absolute", width: "23%", height: "24%", left: "27%", bottom: 1 },
  dots: { position: "absolute", left: "5%", bottom: 0, flexDirection: "row" },
  dotButton: { minWidth: 26, height: 34, alignItems: "center", justifyContent: "center" },
  dot: { width: 5.5, height: 5.5, borderRadius: 5, backgroundColor: "#ffffff85" },
  chosen: { width: 21, backgroundColor: "white" },
  toggle: {
    width: 33,
    height: 33,
    backgroundColor: "#ffffffdf",
    position: "absolute",
    bottom: 8,
    right: 9,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
