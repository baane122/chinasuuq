import { useCallback, useMemo, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { WHATSAPP_LINK } from "@/lib/constants";
import { supabase, withDeadline } from "@/lib/supabase";
import { createPublicationSource } from "./publication";
import { defaultTemplates, productText, templatesSchema } from "./whatsappTemplates";

const source = createPublicationSource(
  "@chinasuuq:whatsapp_templates:templates_v1", defaultTemplates, templatesSchema, AsyncStorage, async () => {
    const { data, error } = await withDeadline(
      supabase.from("whatsapp_templates").select("value,updated_at").eq("key", "templates_v1").maybeSingle(),
      5000, "WhatsApp templates",
    );
    if (error) throw error;
    return data;
  },
);

function link(body: string) {
  return WHATSAPP_LINK + "?text=" + encodeURIComponent(body.replace(/[\ud800-\udfff]/gu, " "));
}

// Resolve before the tap so opening WhatsApp stays inside the user gesture.
export function useWhatsAppTemplates(locale: "en" | "so") {
  const [templates, setTemplates] = useState(defaultTemplates);
  useFocusEffect(useCallback(() => {
    let active = true;
    const update = (value: typeof defaultTemplates) => {
      if (active) setTemplates(value);
    };
    void source.cached().then(update);
    void source.refresh().then(update);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void source.refresh().then(update);
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, []));

  return useMemo(() => ({
    basketTemplate: templates.basket[locale],
    productLink: (details: string) => link(productText(templates.product[locale], details)),
    supportLink: (context?: string) => link(templates.support[locale] + (context ? "\n\n" + context : "")),
  }), [templates, locale]);
}
