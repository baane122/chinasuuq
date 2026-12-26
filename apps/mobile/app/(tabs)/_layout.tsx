import { createRef, useRef } from "react";
import { View, type ViewStyle } from "react-native";
import { Tabs } from "expo-router";
import type { TabsScreenOptions } from "expo-router/js-tabs";
import { BlurTargetView } from "expo-blur";
import { useCartStore } from "@/store/cart";
import { useAuthStore } from "@/store/auth";
import { UnreadCount, useUnreadCount } from "@/components/UnreadCount";
import { useI18n } from "@/lib/i18n";
import { ScreenErrorBoundary } from "@/components/ui/ScreenErrorBoundary";
import { DockBackdrop, DockButton, dockNeedsTarget, type DockTab } from "@/components/ui/GlassDock";
import { useDockMetrics } from "@/components/ui/dockMetrics";

export default function TabLayout() {
  const so = useI18n().locale === "so";
  const { barHeight, bottom, inset, rim, smallLabels } = useDockMetrics();
  const cartCount = useCartStore(s => s.items.reduce((sum, item) => sum + item.quantity, 0));
  const authUser = useAuthStore((s) => s.user);
  const notifCount = useUnreadCount(authUser?.id);
  const targets = useRef(new Map<string, React.RefObject<React.ComponentRef<typeof View> | null>>()).current;
  function target(name: string) {
    if (!targets.has(name)) targets.set(name, createRef<React.ComponentRef<typeof View>>());
    return targets.get(name)!;
  }

  const tab = (name: DockTab, label: string, count = 0): TabsScreenOptions => ({
    title: label,
    tabBarButton: button => <DockButton tab={name} label={label} button={button} count={count} />,
  });
  const frame: ViewStyle = {
    backgroundColor: "transparent", height: barHeight, elevation: 0,
    borderTopWidth: 0, paddingHorizontal: rim, paddingBottom: rim, paddingTop: rim,
  };

  // Keep the checkout summary and primary action outside the overlay. The
  // other screens scroll under the glass and reserve a matching end inset.
  return (
    <UnreadCount.Provider value={notifCount}>
      <Tabs
        backBehavior="firstRoute"
        unstable_screenErrorBoundary={ScreenErrorBoundary}
        screenLayout={({ route, children }) => dockNeedsTarget
          ? <BlurTargetView ref={target(route.name)} style={{ flex: 1 }}>{children}</BlurTargetView>
          : children}
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarHideOnKeyboard: true,
          tabBarBackground: () => <DockBackdrop active={route.name} target={target(route.name)} />,
          tabBarStyle: route.name === "basket"
            ? { ...frame, marginHorizontal: inset, marginBottom: bottom, marginTop: 8 }
            : { ...frame, position: "absolute", start: inset, end: inset, bottom },
        })}
      >
        <Tabs.Screen name="home" options={tab("home", so ? "Hoyga" : "Home")} />
        <Tabs.Screen name="categories" options={tab("categories", so ? "Qaybaha" : smallLabels ? "Browse" : "Categories")} />
        <Tabs.Screen name="basket" options={tab("basket", so ? "Dambiil" : "Basket", cartCount)} />
        <Tabs.Screen name="orders" options={tab("orders", so ? "Dalabyo" : "Orders")} />
        <Tabs.Screen name="account" options={tab("account", so ? "Akoon" : "Account", notifCount)} />
        {/* href: null would make this link-only destination unreachable. */}
        <Tabs.Screen name="markets" options={{
          tabBarButton: () => null,
          tabBarItemStyle: { display: "none" },
        }} />
      </Tabs>
    </UnreadCount.Provider>
  );
}
