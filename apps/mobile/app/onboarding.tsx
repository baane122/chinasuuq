import React, { useState, useRef } from "react";
import { type ComponentRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  TouchableOpacity,
} from "react-native";
import { Image } from "expo-image";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COLORS, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";

import { BrandSignature } from "@/components/ui/BrandSignature";

const ONBOARDING_KEY = "chinasuuq-onboarding-seen";

const SLIDES = [
  {
    id: "1",
    title_en: "Shop China with one tap",
    title_so: "Si fudud uga dalbo Shiinaha",
    subtitle_en: "Order from 1688, Taobao and YiwuGo, delivered to Somalia",
    subtitle_so: "Ka dalbo 1688, Taobao iyo YiwuGo. Waxaan kuugu keenaynaa Soomaaliya.",
    image: require("../assets/onboarding/slide1.webp"),
  },
  {
    id: "2",
    title_en: "We source, inspect & ship",
    title_so: "Waan raadinnaa, hubinnaa oo soo dirnaa",
    subtitle_en: "We find suppliers, check quality, and handle all logistics from China",
    subtitle_so: "Waxaan kuu helnaa alaab-qeybiyeyaal, hubinnaa tayada, una diyaarinnaa alaabta safarka.",
    image: require("../assets/onboarding/slide2.webp"),
  },
  {
    id: "3",
    title_en: "Delivered to your door",
    title_so: "Ilaa albaabkaaga",
    subtitle_en: "Fast delivery across Somalia — Hargeisa, Mogadishu, Bosaso & more",
    subtitle_so: "Gaarsiin degdeg ah oo gaarta Hargeysa, Muqdisho, Boosaaso iyo magaalooyin kale.",
    image: require("../assets/onboarding/slide3.webp"),
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { locale } = useI18n();
  const [index, setIndex] = useState(0);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pageWidth = Math.max(1, width - insets.left - insets.right);
  const artSize = Math.min(280, pageWidth * 0.7, height * 0.32);
  const reducedMotion = usePrefersReduceMotion();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const handleNext = () => {
    if (index < SLIDES.length - 1) {
      const next = index + 1;
      setIndex(next);
      scrollRef.current?.scrollTo({ x: next * pageWidth, animated: !reducedMotion });
    } else {
      AsyncStorage.setItem(ONBOARDING_KEY, "1").catch(() => {});
      router.replace("/(tabs)/home");
    }
  };

  const handleSkip = () => {
    AsyncStorage.setItem(ONBOARDING_KEY, "1").catch(() => {});
    router.replace("/(tabs)/home");
  };


  return (
    <SafeAreaView style={styles.container}>
      {/* Top bar with logo and skip */}
      <View style={styles.topBar}>
        <BrandSignature compact />
        <TouchableOpacity accessibilityRole="button" onPress={handleSkip} style={styles.skipBtn}>
          <Text style={styles.skipText}>
            {locale === "en" ? "Skip" : "Ka bood"}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Slides */}
      <ScrollView
        ref={scrollRef}
        horizontal
        onLayout={() => scrollRef.current?.scrollTo({ x: index * pageWidth, animated: false })}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
          setIndex(Math.max(0, Math.min(SLIDES.length - 1, i)));
        }}
      >
        {SLIDES.map((s) => (
          <ScrollView key={s.id} style={{ width: pageWidth, flexGrow: 0 }} contentContainerStyle={styles.slide}
            showsVerticalScrollIndicator={false}>
            {/* Illustration */}
            <View style={styles.illustrationWrap}>
              <Image source={s.image} style={{ width: artSize, height: artSize }} contentFit="contain" />
            </View>

            {/* Text */}
            <Text accessibilityRole="header" style={styles.title}>
              {locale === "en" ? s.title_en : s.title_so}
            </Text>
            <Text style={styles.subtitle}>
              {locale === "en" ? s.subtitle_en : s.subtitle_so}
            </Text>
          </ScrollView>
        ))}
      </ScrollView>

      {/* Dots */}
      <View accessible accessibilityRole="progressbar" accessibilityValue={{ now: index + 1, min: 1, max: SLIDES.length }} style={styles.dots}>
        {SLIDES.map((_, i) => (
          <View
            key={i}
            style={[styles.dot, i === index && styles.dotActive]}
          />
        ))}
      </View>

      {/* CTA Button */}
      <View style={styles.actions}>
        <TouchableOpacity accessibilityRole="button" style={styles.primaryBtn} onPress={handleNext} activeOpacity={0.85}>
          <Text style={styles.primaryBtnText}>
            {index === SLIDES.length - 1
              ? locale === "en" ? "Get Started" : "Bilow"
              : locale === "en" ? "Continue" : "Sii wad"}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.warmWhite },
  topBar: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 20, paddingVertical: 12,
  },
  skipBtn: { padding: 10, minHeight: 44, justifyContent: "center" },
  skipText: { fontSize: 15, fontFamily: FONTS.semibold, color: COLORS.textSecondary },

  slide: {
    flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 16,
  },
  illustrationWrap: { marginBottom: 24, borderRadius: 30, overflow: "hidden" },

  title: {
    fontSize: 28, fontFamily: FONTS.bold, color: COLORS.black, textAlign: "center",
    letterSpacing: -0.6, marginBottom: 12,
  },
  subtitle: {
    fontSize: 15, color: COLORS.textSecondary, textAlign: "center", lineHeight: 22, maxWidth: 320,
  },

  dots: {
    flexDirection: "row", justifyContent: "center", gap: 8, marginBottom: 24,
  },
  dot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.gray300,
  },
  dotActive: {
    width: 24, backgroundColor: COLORS.primary,
  },

  actions: { paddingHorizontal: 24, paddingBottom: 16 },
  primaryBtn: {
    backgroundColor: COLORS.primary, paddingVertical: 16, borderRadius: RADIUS.lg,
    alignItems: "center", shadowColor: COLORS.primary, shadowOpacity: 0.35,
    shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  primaryBtnText: {
    color: COLORS.black, fontSize: 17, fontFamily: FONTS.semibold, letterSpacing: 0.3,
  },
});
