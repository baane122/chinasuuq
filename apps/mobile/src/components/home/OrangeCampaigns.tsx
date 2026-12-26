import { GlassFace } from "@/components/ui/Glass";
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
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { ArrowRight, Pause, Plane, Play, ScanLine } from "lucide-react-native";
import { COLORS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";

const photos = [
  require("../../../assets/hargeisa/shopper.webp"),
  require("../../../assets/hargeisa/recipient.webp"),
  require("../../../assets/hargeisa/friends.webp"),
];
const duration = 6000;
const ease = Easing.inOut(Easing.sin);

function copy(i: number, so: boolean, city: string) {
  if (i === 0)
    return so
      ? ["Shiinaha", "ilaa " + city + ".", "Soo iibso"]
      : ["From China", "to " + city + ".", "Shop now"];
  if (i === 1)
    return so ? ["Suuqyo badan.", "Hal rar.", "Suuqyada"] : ["Many stores.", "Ship once.", "All markets"];
  return so
      ? ["Ma aragtay?", "Sawir ka qaad.", "Sawir ku raadi"]
      : ["See it?", "Snap it.", "Find by photo"];

}

function Slide({
  index,
  width,
  height,
  active,
  animate,
  city,
  so,
}: {
  index: number;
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
  const [one, two, button] = copy(index, so, city);
  const friends = index === 2;
  const searchPhoto = friends;
  // Leave the illustration unobstructed, including on narrow phones with
  // the wider Somali copy. Device text fitting covers longer profile cities.
  const titleWidth =
    index === 0
      ? city === "Hargeisa"
        ? so
          ? 6.08
          : 5.58
        : Math.max(6.2, two.length * 0.53)
      : index === 1
        ? so
          ? 6.87
          : 5.91
        : so
          ? searchPhoto
            ? 6.65
            : 7.5
          : searchPhoto
            ? 4.55
            : 5.96;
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
    if (index === 1) router.push("/(tabs)/markets");
    else if (searchPhoto) router.push({ pathname: "/search", params: { photo: "1" } });
    else router.push("/search");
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
        colors={["#ff6804", "#ff7504", "#ffac37"]}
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
            width: friends ? width * 0.53 : height * 1.01,
            height: height * 0.962,
            right: friends ? 0 : width * 0.24 - height * 0.505,
            transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          },
        ]}
      >
        <Image
          style={StyleSheet.absoluteFill}
          source={photos[index]}
          contentFit={friends ? "cover" : "contain"}
          contentPosition={friends ? "top center" : "bottom center"}
          transition={0}
        />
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
      {friends ? (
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
              { fontSize: size, lineHeight: Math.round(size * 1.11), letterSpacing: -size * 0.049 },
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
          <GlassFace radius={40} />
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
  so,
  city,
  visible,
  pageWidth,
}: {
  so: boolean;
  city?: string | null;
  visible: boolean;
  pageWidth: number;
}) {
  const width = Math.max(1, pageWidth - 32);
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
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [reader, setReader] = useState(false);
  const [dragging, setDragging] = useState(false);
  const reduce = usePrefersReduceMotion();
  const play = !paused && !reduce && !reader && visible && focused && foreground && !dragging;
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
  const go = useCallback(
    (next: number) => {
      pager.current?.scrollTo({ x: next * width, animated: !reduce && !reader });
      setCurrent(next);
    },
    [width, reduce, reader],
  );
  useEffect(() => {
    if (!play) return;
    const timer = setTimeout(() => go((current + 1) % photos.length), duration);
    return () => clearTimeout(timer);
  }, [play, current, go]);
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
          setCurrent(
            Math.min(photos.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))),
          );
        }}
      >
        {photos.map((_, i) => (
          <Slide
            key={i}
            width={width}
            height={height}
            index={i}
            active={current === i}
            animate={play}
            city={destination}
            so={so}
          />
        ))}
      </ScrollView>
      <View style={styles.dots}>
        {photos.map((_, i) => (
          <TouchableOpacity
            key={i}
            accessibilityRole="button"
            accessibilityLabel={(so ? "Bogga " : "Banner ") + (i + 1)}
            accessibilityState={{ selected: i === current }}
            onPress={() => go(i)}
            style={styles.dotButton}
          >
            <View style={[styles.dot, i === current && styles.chosen]} />
          </TouchableOpacity>
        ))}
      </View>
      {!reader && !reduce && (
        <TouchableOpacity
          onPress={() => setPaused((v) => !v)}
          style={styles.toggle}
          hitSlop={6}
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
  frame: { alignSelf: "center", overflow: "hidden", borderRadius: 25, backgroundColor: "#ff7005" },
  sun: { position: "absolute", backgroundColor: "#ffce6855", borderColor: "#ffe0a04d" },
  subject: { position: "absolute", bottom: -1 },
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
