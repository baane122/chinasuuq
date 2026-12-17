import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  Text,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { COLORS, SPACING, RADIUS, FONTS } from "@/lib/theme";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { useI18n } from "@/lib/i18n";
import { categoryKey, categoryLabel, type BrowseCategory } from "@/api/categories";
import { SOMALIA_PICKS } from "@/lib/somaliaPicks";

// These are the same covers customers see in the web category row. Do not
// depend on the inventory response for the first paint or for offline use.
const covers = new Map<string, number>();
for (const pick of SOMALIA_PICKS) {
  for (const name of [pick.slug, pick.category, pick.categorySo]) {
    const key = categoryKey(name);
    if (!covers.has(key)) covers.set(key, pick.image);
  }
}

interface CategoryChipsProps {
  /** Categories for the cards on this screen, already sorted and counted. */
  categories: BrowseCategory[];
  selected?: string;
  onSelect?: (id: string) => void;
  /** Total products behind the "All" chip; omit to hide the number. */
  totalCount?: number;
}

function AnimatedChip({
  isActive,
  emoji,
  iconUrl,
  cover,
  label,
  count,
  showCount,
  onPress,
}: {
  isActive: boolean;
  emoji: string | null;
  iconUrl: string | null;
  cover?: number;
  label: string;
  count: number;
  showCount: boolean;
  onPress: () => void;
}) {
  const reduced = usePrefersReduceMotion();
  const [failed, setFailed] = useState<string | null>(null);
  const icon = iconUrl && failed !== iconUrl ? { uri: iconUrl } : cover;
  const scale = useRef(new Animated.Value(isActive ? 1 : 0.92)).current;

  useEffect(() => {
    if (isActive && !reduced) {
      scale.setValue(0.92);
      Animated.spring(scale, {
        toValue: 1,
        friction: 3,
        tension: 140,
        useNativeDriver: true,
      }).start();
    } else {
      scale.setValue(1);
    }
  }, [isActive, scale, reduced]);

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        style={[styles.chip, isActive && styles.chipActive]}
        accessibilityRole="button" accessibilityState={{selected: isActive}}
        activeOpacity={0.75}
        onPress={onPress}
      >
        {icon ? (
          <Image
            source={icon}
            onError={iconUrl && failed !== iconUrl ? () => setFailed(iconUrl) : undefined}
            accessible={false}
            style={styles.chipIconImg}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
        ) : emoji ? (
          <Text style={styles.emoji}>{emoji}</Text>
        ) : null}
        <Text style={[styles.label, isActive && styles.labelActive]} numberOfLines={1}>
          {label}
        </Text>
        {showCount && (
          <View style={[styles.countBadge, isActive && styles.countBadgeActive]}>
            <Text style={[styles.countText, isActive && styles.countTextActive]}>
              {count}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

/** Includes database categories and locally available product ideas. */
export function CategoryChips({
  categories,
  selected = "all",
  onSelect,
  totalCount,
}: CategoryChipsProps) {
  const { locale } = useI18n();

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
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      contentContainerStyle={styles.container}
    >
      <AnimatedChip
        isActive={selected === "all"}
        emoji={null}
        iconUrl={null}
        label={locale === "so" ? "Dhammaan" : "All categories"}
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
            isActive={selected === cat.id}
            emoji={iconIsUrl ? null : cat.icon}
            iconUrl={iconIsUrl ? cat.icon : cat.imageUrl}
            cover={cat.keys.map(key => covers.get(key)).find(Boolean)}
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
  container: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
  },
  chip: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 16,
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: COLORS.softOrange,
    borderColor: COLORS.primary,
  },
  emoji: {
    fontSize: 15,
  },
  chipIconImg: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.gray100,
  },
  label: {
    fontSize: 13,
    fontFamily: FONTS.medium,
    color: COLORS.black,
  },
  labelActive: {
    color: COLORS.black,
    fontFamily: FONTS.semibold,
  },
  countBadge: {
    minWidth: 20,
    alignItems: "center",
    borderRadius: RADIUS.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: COLORS.gray100,
  },
  countBadgeActive: {
    backgroundColor: "rgba(255,255,255,0.25)",
  },
  countText: {
    fontSize: 10,
    fontFamily: FONTS.semibold,
    color: COLORS.textSecondary,
  },
  countTextActive: {
    color: COLORS.black,
  },
});
