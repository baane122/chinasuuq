"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ArrowRight, Link2, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { quoteInput } from "@/lib/quoteInput";

// Keep the database client and assistant out of the initial landing page bundle.
const QuoteRequestModal = dynamic(() => import("@/components/quote/QuoteRequestModal"), {
  ssr: false,
  loading: () => <Loader2 role="status" aria-label="Loading" className="mt-2 size-5 animate-spin text-brand-600" />,
});

export default function SearchBar() {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const placeholder = locale === "so" ? "Geli xiriiriye ama magaca alaabta" : "Paste a link or describe a product";
  const { url, description } = quoteInput(query);
  return (
    <>
      <form onSubmit={(event) => { event.preventDefault(); setOpen(true); }}
        className="flex w-full flex-col gap-2 rounded-2xl border border-dark-900/10 bg-white p-2 shadow-e2 transition-shadow focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/10 sm:flex-row">
        <label className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
          <Link2 className="size-5 shrink-0 text-brand-600" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label={placeholder}
            placeholder={placeholder} className="min-w-0 flex-1 bg-transparent py-2 text-base text-dark-900 outline-none placeholder:text-dark-500 sm:text-sm" />
        </label>
        <button type="submit" className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-500 px-5 text-sm font-bold text-dark-950 transition-colors hover:bg-brand-400">
          {t("nav.getQuote")} <ArrowRight className="size-4" />
        </button>
      </form>
      {open && <QuoteRequestModal open onClose={() => setOpen(false)} defaultUrl={url} defaultDescription={description} />}
    </>
  );
}
