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
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      clearTimeout(timer);
      if (pending || disposed || AppState.currentState !== "active") return;
      pending = true;
      try {
        const count = await getUnreadNotificationCount(userId);
        if (!disposed) setLast({ user: userId, count });
      } catch {
        // Keep the last confirmed count on a temporary network failure.
      } finally {
        pending = false;
        if (!disposed && AppState.currentState === "active") timer = setTimeout(refresh, 30000);
      }
    };
    void refresh();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
      else clearTimeout(timer);
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      listener.remove();
    };
  }, [userId]);
  return last && last.user === userId ? last.count : 0;
}
