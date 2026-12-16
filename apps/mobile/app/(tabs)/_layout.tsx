import { useEffect, useRef, type ReactNode } from "react";
import { usePrefersReduceMotion } from "@/lib/useReduceMotion";
import { Tabs, usePathname } from "expo-router";
import { Home, Store, ShoppingBag, User } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Animated, View, Text, StyleSheet } from "react-native";
import { UnreadCount, useUnreadCount } from "@/components/UnreadCount";
import { COLORS, RADIUS, FONTS } from "@/lib/theme";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { useI18n } from "@/lib/i18n";
import { ScreenErrorBoundary } from "@/components/ui/ScreenErrorBoundary";

function TabIcon({ focused, children }: { focused: boolean; children: ReactNode }) {
  const reduced = usePrefersReduceMotion();
  const progress = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { progress.setValue(focused ? 1 : 0); return; }
    const motion = Animated.spring(progress, {
      toValue: focused ? 1 : 0, damping: 15, stiffness: 240, mass: 0.7,
      useNativeDriver: true, isInteraction: false,
    });
    motion.start();
    return () => motion.stop();
  }, [focused, progress, reduced]);
  return <Animated.View style={{transform: [
    {translateY: progress.interpolate({inputRange: [0, 1], outputRange: [0, -2]})},
    {scale: progress.interpolate({inputRange: [0, 1], outputRange: [1, 1.07]})},
  ]}}>{children}</Animated.View>;
}

export default function TabLayout() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const isMarketplaceFlow = pathname.startsWith("/marketplace/");
  const cartCount = useCartStore((s) => s.items.length);
  const authUser = useAuthStore((s) => s.user);

  const notifCount = useUnreadCount(authUser?.id);

  // No navigation happens here. A layout used to render `<Redirect href="/staff-info" />`
  // whenever the staff store reported `isActive`, and isActive was set by every
  // staff sign-in — so staff users could never reach a tab: the welcome screen
  // sent them to `/` → `/(tabs)/home` → redirected again, on an infinite loop
  // (and its own 3s timer re-fired it). Layouts must not redirect on derived
  // state; staff mode is an opt-in surfaced by StaffEntryBanner on the tabs.
  return (
    <UnreadCount.Provider value={notifCount}>
    <Tabs
      unstable_screenErrorBoundary={ScreenErrorBoundary}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.gray300,
        tabBarStyle: {
          display: isMarketplaceFlow ? "none" : "flex",
          backgroundColor: COLORS.darkSurface,
          borderTopWidth: 0,
          borderTopLeftRadius: RADIUS.xl,
          borderTopRightRadius: RADIUS.xl,
          height: 60 + Math.max(insets.bottom, 8),
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 8),
          // Shadow
          shadowColor: "#000",
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.14,
          shadowRadius: 12,
          elevation: 16,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: FONTS.semibold,
          marginTop: 2,
        },
        tabBarIconStyle: {
          marginBottom: -2,
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: t("nav.home"),
          tabBarIcon: ({ color, size, focused }) => <TabIcon focused={focused}><Home size={size} color={color} /></TabIcon>,
        }}
      />
      <Tabs.Screen
        name="markets"
        options={{
          title: t("nav.markets"),
          tabBarIcon: ({ color, size, focused }) => <TabIcon focused={focused}><Store size={size} color={color} /></TabIcon>,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: t("nav.orders"),
          tabBarAccessibilityLabel: `${t("nav.orders")}, ${t("nav.cart")} ${cartCount}`,
          tabBarIcon: ({ color, size, focused }) => (
            <View>
              <TabIcon focused={focused}><ShoppingBag size={size} color={color} /></TabIcon>
              {cartCount > 0 && (
                <View style={tabStyles.badge}>
                  <Text style={tabStyles.badgeText}>
                    {cartCount > 99 ? "99+" : cartCount}
                  </Text>
                </View>
              )}
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t("nav.account"),
          tabBarAccessibilityLabel: `${t("nav.account")}, ${t("nav.notifications")} ${notifCount}`,
          tabBarIcon: ({ color, size, focused }) => (
            <View>
              <TabIcon focused={focused}><User size={size} color={color} /></TabIcon>
              {notifCount > 0 && (
                <View style={tabStyles.badge}>
                  <Text style={tabStyles.badgeText}>
                    {notifCount > 99 ? "99+" : notifCount}
                  </Text>
                </View>
              )}
            </View>
          ),
        }}
      />
    </Tabs>
    </UnreadCount.Provider>
  );
}

const tabStyles = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -4,
    right: -8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 10,
    fontFamily: FONTS.bold,
    color: COLORS.white,
  },
});
