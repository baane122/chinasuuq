"use client";

import { useState } from "react";
import { MessageCircle, ArrowUpRight } from "lucide-react";
import { defaults, fillMessage, statusText, type Language } from "@/lib/whatsappTemplates";
import { fetchTemplates } from "@/lib/whatsappPublished";
import { useLoaderEffect } from "@/lib/useLoaderEffect";

type Recipient = { phone: string; reference: string; status: string };

export function WhatsAppOrder({ phone, reference, status }: Recipient) {
  const [open, setOpen] = useState(false);
  const digits = phone.replace(/[\s().-]/g, "").replace(/^\+/, "");
  if (!/^[1-9]\d{6,14}$/.test(digits)) {
    return <p className="basis-full text-xs text-[var(--admin-text-muted)]">Add a phone number with country code to use WhatsApp.</p>;
  }
  return <>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
      <MessageCircle size={16} aria-hidden />WhatsApp
    </button>
    {open && <OrderPreview reference={reference} status={status} phone={digits} />}
  </>;
}

function OrderPreview({ phone, reference, status }: Recipient) {
  const [lang, setLang] = useState<Language>("en");
  const [source, setSource] = useState<typeof defaults.order | null>(null);
  const [offline, setOffline] = useState(false);
  useLoaderEffect(async ({ cancelled }) => {
    try {
      const edition = await fetchTemplates();
      if (!cancelled()) setSource(edition.content.order);
    } catch {
      if (cancelled()) return;
      setOffline(true);
      setSource(defaults.order);
    }
  }, []);
  const message = source && fillMessage(source[lang], { reference, status: statusText(status, lang) });
  return (
    <section aria-label="WhatsApp order preview" className="min-w-0 basis-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>To +{phone}</strong>
        <select className="admin-input max-w-32" aria-label="Message language" value={lang}
          onChange={event => setLang(event.currentTarget.value === "so" ? "so" : "en")}>
          <option value="en">English</option><option value="so">Soomaali</option>
        </select>
      </div>
      {offline && <p role="status" className="mt-2 text-xs">Couldn’t check the published message. Showing the default.</p>}
      <p lang={lang} className="my-3 whitespace-pre-wrap wrap-anywhere">{message || "Loading message…"}</p>
      {message && <a href={"https://wa.me/" + phone + "?text=" + encodeURIComponent(message)} target="_blank" rel="noopener noreferrer"
        className="admin-btn-outline">Open WhatsApp <ArrowUpRight size={15} aria-hidden /></a>}
      <p className="mt-2 text-xs text-[var(--admin-text-muted)]">Review the recipient and press Send in WhatsApp when ready.</p>
    </section>
  );
}
