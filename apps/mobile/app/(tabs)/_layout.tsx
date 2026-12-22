import { Tabs } from "expo-router";
import { Home, LayoutGrid, ShoppingBag, Package, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Animated, View, Text, StyleSheet, type ColorValue } from "react-native";
import { useEffect, useRef, useState } from "react";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { COLORS, RADIUS, FONTS } from "@/lib/theme";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { getUnreadNotificationCount } from "@/db";
import { useI18n } from "@/lib/i18n";
import { ScreenErrorBoundary } from "@/components/ui/ScreenErrorBoundary";

function TabIcon({
  icon: Icon,
  focused,
  color,
  count = 0,
}: {
  icon: typeof Home;
  focused: boolean;
  color: ColorValue;
  count?: number;
}) {
  const reduceMotion = usePrefersReduceMotion();
  const tint = typeof color === "string" ? color : COLORS.textMuted;
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!focused || reduceMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.9);
    const feedback = Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 210,
      useNativeDriver: true,
    });
    feedback.start();
    return () => feedback.stop();
  }, [focused, reduceMotion, scale]);

  return (
    <Animated.View
      style={[tabStyles.icon, focused && tabStyles.activeIcon, { transform: [{ scale }] }]}
    >
      <Icon size={21} color={focused ? COLORS.primary : tint} strokeWidth={focused ? 2.2 : 1.8} />
      {count > 0 && (
        <View style={tabStyles.badge}>
          <Text style={tabStyles.badgeText} maxFontSizeMultiplier={1.2}>
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      )}
    </Animated.View>
  );
}

export default function TabLayout() {
  const { locale } = useI18n();
  const so = locale === "so";
  const insets = useSafeAreaInsets();
  const cartCount = useCartStore((s) => s.items.length);
  const authUser = useAuthStore((s) => s.user);

  // Unread notification count badge — poll on mount while signed in.
  const [notifCount, setNotifCount] = useState(0);
  useEffect(() => {
    if (!authUser?.id) {
      setNotifCount(0);
      return;
    }
    let cancelled = false;
    const refreshCount = async () => {
      const n = await getUnreadNotificationCount(authUser.id);
      if (!cancelled) setNotifCount(n);
    };
    refreshCount();
    const timer = setInterval(refreshCount, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [authUser?.id]);

  // No navigation happens here. A layout used to render `<Redirect href="/staff-info" />`
  // whenever the staff store reported `isActive`, and isActive was set by every
  // staff sign-in — so staff users could never reach a tab: the welcome screen
  // sent them to `/` → `/(tabs)/home` → redirected again, on an infinite loop
  // (and its own 3s timer re-fired it). Layouts must not redirect on derived
  // state; staff mode is an opt-in surfaced by StaffEntryBanner on the tabs.
  return (
    <Tabs
      backBehavior="firstRoute"
      unstable_screenErrorBoundary={ScreenErrorBoundary}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primaryDark,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelPosition: "below-icon",
        tabBarStyle: {
          backgroundColor: COLORS.white,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: COLORS.border,
          height: 60 + Math.max(insets.bottom, 6),
          paddingTop: 5,
          paddingBottom: Math.max(insets.bottom, 6),
          shadowColor: "#62310C",
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.05,
          shadowRadius: 12,
          elevation: 7,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: FONTS.semibold,
          letterSpacing: -0.2,
        },
        tabBarIconStyle: { width: 46, height: 30 },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: so ? "Hoyga" : "Home",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon icon={Home} color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="categories"
        options={{
          title: so ? "Qaybaha" : "Categories",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon icon={LayoutGrid} color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="basket"
        options={{
          title: so ? "Dambiil" : "Basket",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon icon={ShoppingBag} color={color} focused={focused} count={cartCount} />
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: so ? "Dalabyo" : "Orders",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon icon={Package} color={color} focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: so ? "Akoon" : "Account",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon icon={User} color={color} focused={focused} count={notifCount} />
          ),
        }}
      />
      <Tabs.Screen name="markets" options={{ href: null }} />
    </Tabs>
  );
}

const tabStyles = StyleSheet.create({
  icon: {
    width: 46,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.pill,
  },
  activeIcon: {
    backgroundColor: COLORS.softOrange,
  },
  badge: {
    position: "absolute",
    top: -3,
    right: -5,
    minWidth: 18,
    minHeight: 18,
    borderRadius: RADIUS.pill,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 13,
    fontFamily: FONTS.bold,
    color: COLORS.black,
  },
});
