import { GlassPressable } from "@/components/ui/Glass";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  TouchableOpacity,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { AuthSubmitButton } from "@/components/auth/AuthSubmitButton";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";

const ONBOARDING_KEY = "chinasuuq-onboarding-seen";

const DOT_STEP = 44;

const SLIDES = [
  {
    id: "1",
    title_en: "Shop from China",
    title_so: "Ka dalbo Shiinaha",
    subtitle_en: "Request products from 1688, Alibaba.com, YiwuGo and ChinaGoods.",
    subtitle_so: "Ka codso alaab 1688, Alibaba.com, YiwuGo iyo ChinaGoods.",
    image: require("../assets/hargeisa/orbit.webp"),
  },
  {
    id: "2",
    title_en: "We source, inspect & ship",
    title_so: "Waxaan raadinaa, hubinnaa oo dirnaa",
    subtitle_en: "We find suppliers, check quality, and handle all logistics from China",
    subtitle_so: "Waxaan helaynaa iibiyeyaal, hubinnaa tayada, oo maamulnaa dhammaan logistics-ka Shiinaha",
    image: require("../assets/hargeisa/shutter.webp"),
  },
  {
    id: "3",
    title_en: "Delivered to your door",
    title_so: "Waxaa laguu geeyaa albaabkaaga",
    subtitle_en: "Fast delivery across Somalia — Hargeisa, Mogadishu, Bosaso & more",
    subtitle_so: "Waxaan alaabta kuugu keennaa Hargeysa, Muqdisho, Boosaaso iyo magaalooyin kale.",
    image: require("../assets/hargeisa/airlift.webp"),
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  const reduceMotion = usePrefersReduceMotion();
  const { width, height, fontScale } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [pageWidth, setPageWidth] = useState(width);
  const previousWidth = useRef(pageWidth);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const compact = height < 700 || fontScale > 1.25;
  const artSize = Math.round(Math.min(pageWidth * 0.82, height * (compact ? 0.35 : 0.41), 410));
  const english = locale === "en";
  const skip = english ? "Skip" : "Ka bood";
  const action = index === SLIDES.length - 1
    ? english ? "Get Started" : "Bilow"
    : english ? "Continue" : "Sii wad";

  // A resize can change the page width without changing the selected slide.
  useEffect(() => {
    if (previousWidth.current === pageWidth) return;
    previousWidth.current = pageWidth;
    scrollRef.current?.scrollTo({ x: index * pageWidth, animated: false });
  }, [index, pageWidth]);

  const progress = useAnimatedStyle(() => ({
    transform: [{
      translateX: reduceMotion
        ? index * DOT_STEP
        : withTiming(index * DOT_STEP, { duration: 240 }),
    }],
  }), [index, reduceMotion]);

  const moveTo = (next: number) => {
    setIndex(next);
    scrollRef.current?.scrollTo({ x: next * pageWidth, animated: !reduceMotion });
  };

  const handleSkip = () => {
    AsyncStorage.setItem(ONBOARDING_KEY, "1").catch(() => {});
    router.replace("/(tabs)/home");
  };

  const handleNext = () => {
    if (index < SLIDES.length - 1) {
      moveTo(index + 1);
    } else {
      handleSkip();
    }
  };

  return (
    <LinearGradient
      colors={["#FFE9D2", COLORS.warmWhite, COLORS.white]}
      locations={[0, 0.62, 1]}
      style={styles.container}
    >
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.topBar}>
          <Text
            style={styles.wordmark}
            accessibilityLabel="ChinaSuuq"
            allowFontScaling={false}
          >
            China<Text style={styles.accent}>Suuq</Text>
          </Text>
          <GlassPressable
            onPress={handleSkip}
            style={styles.skipBtn}
            accessibilityRole="button"
            accessibilityLabel={skip}
          >
            <Text style={styles.skipText}>{skip}</Text>
          </GlassPressable>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onLayout={({ nativeEvent }) => {
            if (nativeEvent.layout.width > 0) setPageWidth(nativeEvent.layout.width);
          }}
          onMomentumScrollEnd={({ nativeEvent }) => {
            const position = Math.round(nativeEvent.contentOffset.x / pageWidth);
            setIndex(Math.max(0, Math.min(SLIDES.length - 1, position)));
          }}
        >
          {SLIDES.map((slide, i) => (
            <ScrollView
              key={slide.id}
              style={[styles.page, { width: pageWidth }]}
              contentContainerStyle={styles.slide}
              showsVerticalScrollIndicator={false}
              accessibilityElementsHidden={i !== index}
              importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}
            >
              <View style={{ width: artSize, height: artSize }}>
                <LinearGradient
                  colors={["#FFF7ED", "#FFE2BE"]}
                  start={{ x: 0.25, y: 0 }}
                  end={{ x: 0.8, y: 1 }}
                  style={styles.halo}
                />
                <Image
                  source={slide.image}
                  style={styles.illustration}
                  contentFit="contain"
                  accessible={false}
                />
              </View>
              <Text
                accessibilityRole="header"
                style={[styles.title, compact && styles.titleCompact]}
              >
                {english ? slide.title_en : slide.title_so}
              </Text>
              <Text style={[styles.subtitle, compact && styles.subtitleCompact]}>
                {english ? slide.subtitle_en : slide.subtitle_so}
              </Text>
            </ScrollView>
          ))}
        </ScrollView>

        <View style={[styles.actions, compact && styles.actionsCompact]}>
          <View style={styles.dots}>
            {SLIDES.map((slide, i) => (
              <TouchableOpacity
                key={slide.id}
                style={styles.dotTarget}
                onPress={() => moveTo(i)}
                accessibilityRole="button"
                accessibilityLabel={english ? slide.title_en : slide.title_so}
                accessibilityState={{ selected: i === index }}
              >
                <View style={styles.dot} />
              </TouchableOpacity>
            ))}
            <Animated.View pointerEvents="none" style={[styles.activeDot, progress]} />
          </View>
          <AuthSubmitButton label={action} onPress={handleNext} />
        </View>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.warmWhite,
  },
  safeArea: {
    flex: 1,
  },
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 880,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm,
    gap: SPACING.md,
  },
  wordmark: {
    fontSize: 26,
    fontFamily: FONTS.bold,
    letterSpacing: -1.65,
    color: "#191816",
  },
  accent: {
    color: "#FF690F",
  },
  skipBtn: {
    flexShrink: 1,
    minWidth: 54,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.pill,
    backgroundColor: "#FFFFFFC9",
  },
  skipText: {
    textAlign: "center",
    fontSize: 14,
    fontFamily: FONTS.semibold,
    color: "#51483E",
  },
  pager: {
    flex: 1,
  },
  page: {
    flexGrow: 0,
    flexShrink: 0,
  },
  slide: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
  },
  halo: {
    position: "absolute",
    left: "5%",
    top: "5%",
    height: "90%",
    width: "90%",
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.white,
  },
  illustration: {
    width: "100%",
    height: "100%",
  },
  title: {
    maxWidth: 460,
    fontSize: 34,
    lineHeight: 40,
    fontFamily: FONTS.bold,
    color: "#191816",
    textAlign: "center",
    letterSpacing: -1.3,
    marginTop: SPACING.xxxl,
  },
  titleCompact: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -1,
    marginTop: SPACING.lg,
  },
  subtitle: {
    fontSize: 16,
    fontFamily: FONTS.regular,
    color: "#695F55",
    textAlign: "center",
    lineHeight: 24,
    maxWidth: 390,
    marginTop: SPACING.md,
  },
  subtitleCompact: { fontSize: 15, lineHeight: 21, marginTop: SPACING.sm },
  dots: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
  },
  dotTarget: {
    width: DOT_STEP,
    height: DOT_STEP,
    justifyContent: "center",
    alignItems: "center",
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: "#D9CFC4",
  },
  activeDot: {
    position: "absolute",
    left: (DOT_STEP - 26) / 2,
    top: (DOT_STEP - 8) / 2,
    width: 26,
    height: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: "#FF690F",
  },
  actions: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 500,
    paddingHorizontal: SPACING.xl,
    paddingBottom: SPACING.xxl,
  },
  actionsCompact: {
    paddingBottom: SPACING.md,
  },
});
