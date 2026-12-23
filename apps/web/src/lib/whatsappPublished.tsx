"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { defaults, WHATSAPP_KEY, publishedSchema, type WhatsAppTemplates } from "@/lib/whatsappTemplates";
import { waLink } from "@/lib/whatsapp";
import { useI18n } from "@/lib/i18n";

export type TemplateEdition = { content: WhatsAppTemplates; timestamp: string | null };
export const originalTemplates: TemplateEdition = { content: defaults, timestamp: null };

export function parseTemplates(row: { value: unknown; updated_at: unknown }): TemplateEdition {
  const content = publishedSchema.safeParse(row.value);
  if (!content.success || typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) {
    throw new Error("The saved templates have an unfamiliar format. Publishing is paused to protect them.");
  }
  return { content: content.data, timestamp: row.updated_at };
}

export async function fetchTemplates(): Promise<TemplateEdition> {
  const { data, error } = await supabase.from("whatsapp_templates").select("value,updated_at")
    .eq("key", WHATSAPP_KEY).abortSignal(AbortSignal.timeout(10000)).maybeSingle();
  if (error) {
    throw new Error(error.code === "PGRST205" || error.code === "42P01"
      ? "The templates database needs setup. You can still draft and preview messages locally."
      : "Couldn’t check the published templates. Reload before publishing.");
  }
  return data ? parseTemplates(data) : originalTemplates;
}

// One read per storefront layout. The bundled bilingual copy also works on static exports.
const Context = createContext(defaults);
export function WhatsAppProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState(defaults);
  useLoaderEffect(async ({ cancelled }) => {
    const version = await fetchTemplates().catch(() => originalTemplates);
    if (!cancelled()) setMessages(version.content);
  }, []);
  return <Context.Provider value={messages}>{children}</Context.Provider>;
}

export function useWhatsAppTemplates() {
  return useContext(Context);
}

export function useSupportLink() {
  const { locale } = useI18n();
  return waLink(useWhatsAppTemplates().support[locale]);
}
