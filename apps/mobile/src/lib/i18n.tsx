import React, { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import en from "@/i18n/en.json";
import so from "@/i18n/so.json";

type Locale = "en" | "so";
type Translations = typeof en;

const translations: Record<Locale, Translations> = { en, so };
const LOCALE_KEY = "chinasuuq-locale";
/** The marketplace WebView target follows the app locale until the customer
 *  explicitly picks English/Somali/original inside that WebView. */
export const WEBVIEW_TRANSLATE_KEY = "chinasuuq-webview-translate";
export const WEBVIEW_TRANSLATE_EXPLICIT_KEY = "chinasuuq-webview-translate-explicit";

interface I18nContextType {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<void>;
  t: (key: string) => string;
  loaded: boolean;
}

const I18nContext = createContext<I18nContextType>({
  locale: "en",
  setLocale: async () => {},
  t: (key: string) => key,
  loaded: false,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");
  const [loaded, setLoaded] = useState(false);

  // Load saved locale on mount
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(LOCALE_KEY);
        if (stored && (stored === "en" || stored === "so")) {
          setLocaleState(stored);
        }
      } catch (e) {
        console.warn("[i18n] saved language unreadable, using default", e);
      }
      setLoaded(true);
    })();
  }, []);

  const setLocale = useCallback(async (newLocale: Locale) => {
    setLocaleState(newLocale);
    try {
      // Both writes are fire-and-forget: the UI switches immediately, and the
      // marketplace WebView follows on its next injection unless the customer
      // has made an explicit choice inside that WebView.
      await AsyncStorage.setItem(LOCALE_KEY, newLocale);
      const explicit = await AsyncStorage.getItem(WEBVIEW_TRANSLATE_EXPLICIT_KEY);
      if (explicit !== "1") {
        await AsyncStorage.setItem(WEBVIEW_TRANSLATE_KEY, JSON.stringify(newLocale));
      }
    } catch (e) {
      // If this fails the app forgets the chosen language on next launch.
      console.warn("[i18n] language not persisted", e);
    }
  }, []);

  const t = useCallback(
    (key: string): string => {
      const keys = key.split(".");
      let value: any = translations[locale];
      for (const k of keys) {
        value = value?.[k];
      }
      return (typeof value === "string" ? value : key) as string;
    },
    [locale]
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, t, loaded }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
