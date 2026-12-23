import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { createPublicationSource } from "@/api/publication";
import { mobileHomeSchema, defaultHome, scheduledHome } from "@/api/mobileHome";
import { supabase, withDeadline } from "@/lib/supabase";

const source = createPublicationSource("@chinasuuq:mobile_home:home_v1", defaultHome, mobileHomeSchema, AsyncStorage, async () => {
  const { data, error } = await withDeadline(
    supabase.from("mobile_home").select("value,updated_at").eq("key", "home_v1").maybeSingle(),
    5000,
    "Home banners",
  );
  if (error) throw error;
  return data;
});

export function useMobileHome() {
  const [home, setHome] = useState(defaultHome);
  const [now, setNow] = useState(Date.now);
  const focused = useRef(false);

  const refresh = useCallback(async () => {
    const value = await source.refresh();
    if (focused.current) {
      setHome(value);
      setNow(Date.now());
    }
  }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    setNow(Date.now());
    void source.cached().then((value) => {
      if (focused.current) setHome(value);
    });
    void refresh();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setNow(Date.now());
        void refresh();
      }
    });
    return () => {
      focused.current = false;
      listener.remove();
    };
  }, [refresh]));

  const { active, nextChange } = useMemo(() => scheduledHome(home, now), [home, now]);
  useEffect(() => {
    if (!Number.isFinite(nextChange)) return;
    // Recheck distant dates before the native timer's signed 32-bit limit.
    const delay = Math.max(1, Math.min(nextChange - Date.now(), 86_400_000));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [nextChange, now]);
  return { campaigns: active, refreshCampaigns: refresh };
}
