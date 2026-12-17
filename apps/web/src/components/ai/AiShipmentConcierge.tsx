"use client";

import { useState } from "react";
import { Sparkles, Loader2, AlertTriangle } from "lucide-react";
import { aiChat } from "@/lib/ai/client";
import { useI18n } from "@/lib/i18n";

interface Props {
  /** Order reference the user just tracked, e.g. CS-2026-0001 */
  orderReference: string;
}

/**
 * Why the panel has no answer. "read" = one of the two tracking queries never
 * gave us a usable result, so NOTHING was looked at and we must not let the
 * model improvise; "ai" = the data was read and the assistant itself failed.
 */
type Failure = "read" | "ai" | null;

/** The order columns this panel reads; RLS decides what a guest can see. */
interface TrackedOrder {
  status?: string;
  shipping_method?: string;
  payment_status?: string;
}

/**
 * One PostgREST collection read, with "the request failed" kept DISTINCT from
 * "the server answered: zero rows".
 *
 * Both used to collapse into `.catch(() => null)`, so a dead network looked
 * exactly like an order that does not exist: the concierge got
 * `{order: null, events: null}` and wrote a confident tracking story about a
 * parcel nobody had read. A non-2xx answer, a thrown transport error and a
 * PostgREST error body (which is a JSON object, not an array) all count as a
 * failed read; only a genuine array — empty included — counts as an answer.
 */
async function readCollection<T>(url: string): Promise<{ ok: true; rows: T[] } | { ok: false }> {
  try {
    // Anon key only: this is the public /track panel, and RLS decides what a
    // guest or a signed-in customer may see — the same convention the page's
    // own tracking queries use.
    const res = await fetch(url, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" },
    });
    if (!res.ok) return { ok: false };
    const json: unknown = await res.json();
    return Array.isArray(json) ? { ok: true, rows: json as T[] } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * AI Shipment Concierge — explains the tracked shipment in plain EN or SO.
 * Refresh the same public status that the visitor can see on this page.
 */
export default function AiShipmentConcierge({ orderReference }: Props) {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [lang, setLang] = useState<"en" | "so">(locale === "so" ? "so" : "en");
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);

  const ask = async (language: "en" | "so") => {
    setLoading(true);
    setFailure(null);
    setAnswer(null);
    try {
      const orderRead = await readCollection<TrackedOrder>(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/order_tracking_public?order_number=eq.${encodeURIComponent(orderReference)}&select=status,shipping_method,payment_status`
      );
      if (!orderRead.ok) {
        setFailure("read");
        return;
      }
      if (orderRead.rows.length !== 1 || !orderRead.rows[0].status) {
        setFailure("read");
        return;
      }
      const { status, shipping_method, payment_status } = orderRead.rows[0];
      const prompt =
        `You are ChinaSuuq support. Shipment data JSON:\n${JSON.stringify({ status, shipping_method, payment_status })}\n` +
        `Use only these fields. Never infer locations, dates, fees or events. Explain the current shipment status simply in ${language === "so" ? "Somali (af-Soomaali)" : "English"}, ` +
        `max 3 sentences, then one line 'Next step: ...'.`;
      const result = await aiChat({ messages: [{ role: "user", content: prompt }], tier: "fast", timeoutMs: 30_000 });
      if (result) setAnswer(result);
      else setFailure("ai");
    } catch {
      setFailure("ai");
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = () => {
    setOpen(true);
    ask(lang);
  };

  const switchLang = (l: "en" | "so") => {
    setLang(l);
    ask(l);
  };

  if (!open) {
    return (
      <button
        onClick={handleOpen}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-brand-500/40 bg-brand-500/[0.04] px-4 py-3 text-sm font-semibold text-brand-600 transition hover:bg-brand-500/10"
      >
        <Sparkles className="h-4 w-4" />
        {locale === "so" ? "AI weydii shixnaddan" : "Ask AI about this shipment"}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-brand-500/20 bg-brand-500/[0.04] p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-dark-900">
          <Sparkles className="h-4 w-4 text-brand-500" /> {locale === "so" ? "Sharaxaadda AI" : "AI explanation"}
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-dark-900/10 bg-white p-0.5">
          {(["en", "so"] as const).map((l) => (
            <button
              key={l}
              onClick={() => switchLang(l)}
              disabled={loading}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                lang === l ? "bg-brand-500 text-white" : "text-dark-900/60 hover:text-brand-600"
              }`}
            >
              {l === "en" ? "EN" : "SO"}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="mt-3 flex items-center gap-2 text-xs text-dark-900/50">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-500" /> {locale === "so" ? "Xogta ayaa la akhrinayaa…" : "Reading your shipment…"}
        </div>
      )}

      {failure === "read" && (
        <div className="mt-3 flex items-start gap-2 text-xs text-dark-900/60">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 text-amber-500" />
          <span>
            {locale === "so" ? "Xogta shixnadda lama xaqiijin." : "We couldn’t confirm the latest shipment status."}
            <button
              onClick={() => ask(lang)}
              disabled={loading}
              className="ml-1.5 font-semibold text-brand-600 underline disabled:opacity-50"
            >
              {locale === "so" ? "Isku day mar kale" : "Try again"}
            </button>
          </span>
        </div>
      )}

      {failure === "ai" && (
        <div className="mt-3 flex items-start gap-2 text-xs text-dark-900/60">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 text-amber-500" />
          {locale === "so" ? "AI hadda lama heli karo. La xiriir taageerada." : "AI is unavailable right now — for urgent questions, contact support below."}
        </div>
      )}

      {answer && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-dark-900/80">{answer}</p>}

      <p className="mt-3 text-[10px] text-dark-900/40">{locale === "so" ? "Jawaabta AI ka xaqiiji kooxda taageerada." : "AI-generated — verify with support for anything critical."}</p>
    </div>
  );
}
