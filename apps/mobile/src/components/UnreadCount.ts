import AsyncStorage from "@react-native-async-storage/async-storage";
import { notificationKey, mutedNotificationTypes, parseNotificationSettings, subscribeUnreadBadge } from "@/lib/notificationPreferences";
import { createContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { getUnreadNotificationCount } from "@/db";

export const UnreadCount = createContext(0);

// One foreground poll for the tab bar and home header. Never show the
// previous customer's count while the next account is loading.
export function useUnreadCount(userId?: string) {
  const [last, setLast] = useState<{ user: string; count: number }>();
  useEffect(() => {
    if (!userId) return;
    let disposed = false;
    let pending = false;
    let rerun = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      clearTimeout(timer);
      if (disposed || AppState.currentState !== "active") return;
      if (pending) { rerun = true; return; }
      pending = true;
      try {
        const settings = parseNotificationSettings(await AsyncStorage.getItem(notificationKey(userId)));
        const count = await getUnreadNotificationCount(userId, mutedNotificationTypes(settings));
        if (!disposed && !rerun) setLast({ user: userId, count });
      } catch {
        // Keep the last confirmed count on a temporary network failure.
      } finally {
        pending = false;
        if (!disposed && AppState.currentState === "active") timer = setTimeout(refresh, rerun ? 0 : 30000);
        rerun = false;
      }
    };
    const unsubscribe = subscribeUnreadBadge(refresh);
    void refresh();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
      else clearTimeout(timer);
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      unsubscribe();
      listener.remove();
    };
  }, [userId]);
  return last && last.user === userId ? last.count : 0;
}
