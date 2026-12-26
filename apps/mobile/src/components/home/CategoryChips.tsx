import { GlassFace } from "@/components/ui/Glass";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  Text,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { categoryIllustration } from "./categoryIllustration";
import { Image } from "expo-image";
import { LayoutGrid, Package } from "lucide-react-native";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { useI18n } from "@/lib/i18n";
import { categoryLabel, type BrowseCategory } from "@/api/categories";

interface CategoryChipsProps {
  /** The real categories (from `useBrowseCategories`) — already sorted and counted. */
  categories: BrowseCategory[];
  selected?: string;
  onSelect?: (id: string) => void;
  /** Total products behind the "All" chip; omit to hide the number. */
  totalCount?: number;
}

function AnimatedChip({
  width,
  reduceMotion,
  all = false,
  isActive,
  emoji,
  iconUrl,
  illustration,
  label,
  count,
  showCount,
  onPress,
}: {
  width: number;
  reduceMotion: boolean;
  all?: boolean;
  isActive: boolean;
  emoji: string | null;
  iconUrl: string | null;
  illustration?: number;
  label: string;
  count: number;
  showCount: boolean;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = iconUrl && failedUrl !== iconUrl;
  const diameter = Math.min(width - 8, 62);

  useEffect(() => {
    if (!isActive || reduceMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.9);
    const animation = Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 175,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [isActive, reduceMotion, scale]);

  return (
    <TouchableOpacity
      style={[styles.chip, { width }]}
      activeOpacity={0.78}
      accessibilityRole="button"
      accessibilityLabel={showCount ? [label, count].join(", ") : label}
      accessibilityState={{ selected: isActive }}
      onPress={onPress}
    >
      <Animated.View
        style={[
          styles.icon,
          isActive && styles.iconActive,
          { width: diameter, height: diameter, transform: [{ scale }] },
        ]}
      >
        <GlassFace tone={isActive ? "peach" : "clear"} radius={20} />
        {all ? (
          <LayoutGrid size={26} strokeWidth={1.8} color={COLORS.primaryDark} />
        ) : showImage ? (
          <Image
            source={{ uri: iconUrl }}
            style={styles.chipIconImg}
            contentFit="contain"
            transition={reduceMotion ? 0 : 120}
            cachePolicy="memory-disk"
            recyclingKey={iconUrl}
            onError={() => setFailedUrl(iconUrl)}
          />
        ) : illustration ? (
          <Image source={illustration} style={styles.chipIconImg} contentFit="contain" />
        ) : emoji ? (
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.emoji}>{emoji}</Text>
        ) : (
          <Package size={24} color={COLORS.primaryDark} strokeWidth={1.6} />
        )}
      </Animated.View>
      {showCount && (
        <View style={[styles.countBadge, isActive && styles.countBadgeActive]}>
          <Text
            style={[styles.countText, isActive && styles.countTextActive]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.2}
          >
            {count}
          </Text>
        </View>
      )}
      <Text style={[styles.label, isActive && styles.labelActive]} adjustsFontSizeToFit numberOfLines={3}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

/**
 * The category row, driven by the REAL `categories` table (name_so/name_en per
 * app locale, icon or image, sort_order) with an honest per-shelf count — a
 * category with no products reads as 0 and the grid says so, instead of the old
 * behaviour where ten hardcoded ids matched almost nothing.
 */
export function CategoryChips({
  categories,
  selected = "all",
  onSelect,
  totalCount,
}: CategoryChipsProps) {
  const { locale } = useI18n();
  const reduceMotion = usePrefersReduceMotion();
  const { width } = useWindowDimensions();
  // Give longer Somali category names more room in the horizontal rail.
  const chipWidth = locale === "so"
    ? Math.min(98, Math.max(85, Math.floor((width - 2 * SPACING.lg - 3 * SPACING.xs) / 4)))
    : Math.min(84, Math.max(64, Math.floor((width - 2 * SPACING.lg - 4 * SPACING.xs) / 5)));

  const handlePress = (id: string) => {
    void Haptics.selectionAsync();
    onSelect?.(id);
  };

  // Counts only become meaningful once the catalog itself is on screen; until
  // then chips show no number rather than a misleading row of zeroes.
  const showCounts = totalCount !== undefined && totalCount > 0;

  return (
    <ScrollView
      horizontal
      style={styles.rail}
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      contentContainerStyle={styles.container}
    >
      <AnimatedChip
        isActive={selected === "all"}
        all
        width={chipWidth}
        reduceMotion={reduceMotion}
        emoji={null}
        iconUrl={null}
        label={locale === "so" ? "Dhammaan" : "All"}
        count={totalCount ?? 0}
        showCount={showCounts}
        onPress={() => handlePress("all")}
      />
      {categories.map((cat) => {
        // The icon column is loose data: an http(s) value is an image, anything
        // else (an emoji like 🏠) is text. Either way it is optional.
        const iconIsUrl = Boolean(cat.icon && /^https?:\/\//i.test(cat.icon));
        return (
          <AnimatedChip
            key={cat.id}
            illustration={categoryIllustration(cat)}
            width={chipWidth}
            reduceMotion={reduceMotion}
            isActive={selected === cat.id}
            emoji={iconIsUrl ? null : cat.icon}
            iconUrl={iconIsUrl ? cat.icon : cat.imageUrl}
            label={categoryLabel(cat, locale)}
            count={cat.count}
            showCount={showCounts}
            onPress={() => handlePress(cat.id)}
          />
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rail: { flexGrow: 0 },
  container: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
    gap: SPACING.xs,
  },
  chip: {
    alignItems: "center",
    gap: 7,
  },
  icon: {
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: "transparent",
    backgroundColor: "#FFF5E9",
  },
  iconActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.softOrange,
  },
  emoji: {
    fontSize: 26,
    textAlign: "center",
    maxWidth: "84%",
  },
  chipIconImg: {
    width: "84%",
    height: "84%",
    borderRadius: RADIUS.lg,
  },
  label: {
    maxWidth: "100%",
    color: COLORS.black,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: -0.25,
    fontFamily: FONTS.semibold,
    textAlign: "center",
  },
  labelActive: {
    color: COLORS.primaryDark,
  },
  countBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 19,
    maxWidth: "72%",
    minHeight: 18,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 4,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  countBadgeActive: {
    backgroundColor: COLORS.black,
    borderColor: COLORS.white,
  },
  countText: {
    fontSize: 10,
    lineHeight: 13,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
  },
  countTextActive: {
    color: COLORS.white,
  },
});
