"use client";

import { useMemo, useState, type FormEvent } from "react";
import Image from "next/image";
import type { SomaliaPick } from "@/lib/somaliaPicks";
import { motion } from "framer-motion";
import { useI18n } from "@/lib/i18n";
import { detectMarketplace, quoteInput } from "@/lib/quoteInput";
import { supabase } from "@/lib/supabase";
import AiQuoteAssistant from "@/components/ai/AiQuoteAssistant";
import { waLink } from "@/lib/whatsapp";
import { historicMarketName, sourceMarketName, sourcingMarketplaceValue, unifiedMarkets } from "@/lib/unifiedMarkets";
import { shouldShowQuoteAssistant } from "@/lib/quoteAssistantVisibility";
import {
  PackageSearch, Loader2, CheckCircle2, MessageCircle,
  RotateCcw, ShieldCheck, X,
} from "lucide-react";

/**
 * Customer quote request — the web's first-party conversion path.
 *
 * Writes one row to `sourcing_requests` (RLS allows anon inserts), which lands
 * directly on the admin Sourcing board. The live table has no contact column,
 * so the caller's name/WhatsApp number is embedded as a structured header in
 * `product_description`; a ready-to-push migration
 * (`202609290001_web_quote_flow.sql`) adds real columns for when it is applied.
 *
 * Column contract verified against production 2026-09-29 (see
 * plans/live-schema-contract.md): marketplace is an enum that does NOT include
 * `dollarstore`, so that selection is sent as NULL and stated in the text.
 */

const SOMALI_CITIES = [
  "Mogadishu", "Hargeisa", "Bosaso", "Berbera", "Burao", "Borama",
  "Galkayo", "Garowe", "Kismayo", "Baidoa", "Erigavo", "Other",
];

interface Props {
  /** Preserve product details supplied by incoming quote links. */
  defaultUrl?: string;
  defaultDescription?: string;
  product?: SomaliaPick;
  defaultQuantity?: string;
  /** Pre-select a unified marketplace or compatibility ID from an old quote link. */
  defaultMarketplace?: string;
  /** Called after a successful submit when embedded in a modal. */
  onSubmitted?: () => void;
}

export default function QuoteForm({
  defaultUrl = "", defaultDescription = "", defaultMarketplace,
  product, defaultQuantity = "1", onSubmitted,
}: Props) {
  const { t, locale } = useI18n();

  const [marketplace, setMarketplace] = useState<string>(
    defaultMarketplace && sourceMarketName(defaultMarketplace) ? defaultMarketplace : ""
  );
  // Translate the prefill until the customer makes their own edits.
  const [pick, setPick] = useState(product);
  const [edited, setRequest] = useState<string | null>(null);
  const request = edited ?? (pick
    ? locale === "so" ? pick.titleSo + "\n" + pick.descriptionSo : pick.title + "\n" + pick.description
    : [defaultDescription, defaultUrl].filter(Boolean).join("\n"));
  // Keep shared marketplace URLs attached to the request without a separate field.
  const { url, description } = useMemo(() => quoteInput(request), [request]);
  const [quantity, setQuantity] = useState(defaultQuantity);
  // AI assistant extracted list — appended into the description on accept
  const [aiItems, setAiItems] = useState<{ name: string; quantity: number }[] | null>(null);
  const [city, setCity] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  // Honeypot — bots fill this; humans never see it.
  const [company, setCompany] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState("");

  const detected = useMemo(() => detectMarketplace(url), [url]);

  const mpLabel = (id: string) => sourceMarketName(id) ?? id;
  // Retain the source of a historical prefill without listing retired stores
  // as fresh shopping options. A pasted old link is also recognized by auto.
  const historicalSelection = historicMarketName(marketplace);

  const composedDescription = () => {
    const lines = [
      "[Web quote request]",
      `${t("quote.contactLine")}: ${name.trim()} — ${phone.trim()}`,
    ];
    if (pick) lines.push(`[ChinaSuuq ${pick.id}]`);
    if (marketplace === "dollarstore") lines.push(`${t("quote.marketplace")}: ${mpLabel("dollarstore")}`);
    else if (marketplace) lines.push(`${t("quote.marketplace")}: ${mpLabel(marketplace)}`);
    else if (detected) lines.push(`${t("quote.marketplace")}: ${mpLabel(detected)}`);
    lines.push("", description.trim());
    return lines.join("\n");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (state === "submitting") return;
    if (!description.trim() || description.trim().length < 10) {
      setErrorMsg(t("quote.errDescription"));
      setState("error");
      return;
    }
    if (!name.trim() || !phone.trim()) {
      setErrorMsg(t("quote.errContact"));
      setState("error");
      return;
    }
    if (!city.trim()) {
      setErrorMsg(locale === "so" ? "Geli magaaladaada." : "Enter your destination city.");
      setState("error");
      return;
    }
    if (company) return; // honeypot — pretend success, send nothing

    setState("submitting");
    setErrorMsg(null);
    const chosen = marketplace || detected;
    const summary = `${t("quote.waSummary")} — ${description.trim().slice(0, 120)}${
      url.trim() ? ` (${url.trim()})` : ""
    }`;

    try {
      const { error } = await supabase.from("sourcing_requests").insert({
        // Unknown enum IDs (including Alibaba and historical dollar store)
        // remain present in product_description and the source URL.
        marketplace: sourcingMarketplaceValue(chosen),
        product_url: url.trim(),
        product_description: composedDescription(),
        quantity: Math.max(1, Math.floor(Number(quantity)) || 1),
        destination_city: city.trim(),
        status: "pending",
      });
      if (error) throw error;
    } catch {
      setErrorMsg(t("quote.errSubmit"));
      setState("error");
      return;
    }
    setLastSummary(summary);
    setState("success");
    onSubmitted?.();
  };

  const reset = () => {
    setMarketplace(""); setRequest(""); setQuantity("1"); setPick(undefined);
    setCity(""); setName(""); setPhone(""); setAiItems(null);
    setState("idle"); setErrorMsg(null);
  };

  const inputCls =
    "w-full rounded-xl border border-dark-900/10 bg-white px-4 py-3 text-sm text-dark-900 placeholder:text-dark-500 outline-none transition-all focus:border-brand-500/40 focus:ring-2 focus:ring-brand-500/25";
  const labelCls = "mb-1.5 block text-sm font-semibold text-dark-800";

  if (state === "success") {
    return (
      <motion.div
        role="status"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="rounded-3xl border border-dark-900/[0.06] bg-white p-8 text-center shadow-sm sm:p-12"
      >
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
        </div>
        <h3 className="text-xl font-bold text-dark-900">{t("quote.successTitle")}</h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-dark-900/60">
          {t("quote.successBody")}
        </p>
        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={waLink(lastSummary)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-95 active:scale-[0.98]"
          >
            <MessageCircle className="h-4.5 w-4.5" />
            {t("quote.successWhatsApp")}
          </a>
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-xl border border-dark-900/10 bg-white px-5 py-3 text-sm font-semibold text-dark-700 transition-all hover:border-brand-500/30 hover:text-brand-600"
          >
            <RotateCcw className="h-4 w-4" />
            {t("quote.successAnother")}
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl border border-dark-900/[0.08] bg-white p-5 shadow-e2 sm:p-8"
    >
      {/* honeypot */}
      <input
        type="text"
        name="company"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="pointer-events-none absolute h-0 w-0 opacity-0"
      />

      <div className="space-y-4">
        {pick && (
          <div className="sf-quote-product">
            <Image src={pick.image} width={78} height={78} alt="" />
            <div>
              <small>{locale === "so" ? pick.categorySo : pick.category}</small>
              <strong>{locale === "so" ? pick.titleSo : pick.title}</strong>
            </div>
            <button type="button" className="ml-auto grid size-11 shrink-0 place-items-center rounded-full hover:bg-dark-900/5"
              aria-label={locale === "so" ? "Ka saar alaabta" : "Remove product"}
              onClick={() => {
                setPick(undefined);
                if (edited === null) setRequest("");
              }}>
              <X size={18} />
            </button>
          </div>
        )}
        {/* Description */}
        <div>
          <label htmlFor="q-desc" className={labelCls}>
            {t("quote.descLabel")} <span className="text-brand-500">*</span>
          </label>
          <textarea
            id="q-desc"
            rows={3}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            placeholder={t("quote.descPlaceholder")}
            className={`${inputCls} resize-y`}
            required
          />
        </div>

        {shouldShowQuoteAssistant(state, aiItems) && (
          <details>
            <summary className="mb-2 cursor-pointer text-sm font-semibold text-brand-700">
              {locale === "so" ? "Caawinta liiska alaabta" : "Help me build a list of items"}
            </summary>
            <AiQuoteAssistant
              onExtracted={(items) => {
                setAiItems(items);
                const list = items.map((it) => `• ${it.name} × ${it.quantity}`).join("\n");
                setRequest((value) => [(value ?? request).trim(), list].filter(Boolean).join("\n\n"));
                const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
                if (quantity === "1" && totalQty > 1) setQuantity(String(totalQty));
              }}
            />
          </details>
        )}

        {/* Marketplace + quantity */}
        <div className="sf-fields grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="q-mp" className={labelCls}>
              {t("quote.marketplace")}
            </label>
            <select
              id="q-mp"
              value={marketplace}
              onChange={(e) => setMarketplace(e.target.value)}
              className={inputCls}
            >
              <option value="">{detected ? `${t("quote.auto")} — ${mpLabel(detected)}` : t("quote.notSure")}</option>
              {unifiedMarkets.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
              {historicalSelection && <option value={marketplace}>{historicalSelection} · {locale === "so" ? "Xiriir hore" : "Existing link"}</option>}
            </select>
          </div>
          <div>
            <label htmlFor="q-qty" className={labelCls}>
              {t("quote.quantity")}
            </label>
            <input
              id="q-qty"
              type="number"
              required min={1} max={2147483647} step={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        {/* Destination + contact */}
        <div className="sf-fields grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="q-city" className={labelCls}>
              {t("quote.city")} <span className="text-brand-500">*</span>
            </label>
            <input
              id="q-city" autoComplete="address-level2"
              list="q-cities"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Mogadishu"
              className={inputCls}
              required
            />
            <datalist id="q-cities">
              {SOMALI_CITIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="q-name" className={labelCls}>
              {t("quote.name")} <span className="text-brand-500">*</span>
            </label>
            <input
              id="q-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              className={inputCls}
              required
            />
          </div>
          <div>
            <label htmlFor="q-phone" className={labelCls}>
              {t("quote.phone")} <span className="text-brand-500">*</span>
            </label>
            <input
              id="q-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+252 …"
              autoComplete="tel"
              className={inputCls}
              required
            />
          </div>
        </div>

        {state === "error" && errorMsg && (
          <p role="alert" className="rounded-xl border border-error/20 bg-error/5 px-4 py-3 text-sm text-error">
            {errorMsg}
          </p>
        )}

        <div className="sf-submit flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center text-xs text-dark-600">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 shrink-0 text-brand-500" />
              {t("quote.noPayment")}
            </span>
          </div>
          <button
            type="submit"
            disabled={state === "submitting"}
            className="sf-btn sf-orange shrink-0 disabled:opacity-60"
          >
            {state === "submitting" ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <PackageSearch className="h-4.5 w-4.5" />
            )}
            {t("quote.submit")}
          </button>
        </div>

        {locale === "so" && (
          <p className="text-xs text-dark-600">{t("quote.soNote")}</p>
        )}
      </div>
    </form>
  );
}
