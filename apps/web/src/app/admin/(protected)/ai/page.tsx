"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Send, Trash2, Loader2, Bot, User, Languages, PackageSearch, MessageSquareText, Copy, ShieldCheck, Package, Truck, ClipboardList, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { supabase, edgeFetch, EdgeTimeoutError } from "@/lib/supabase";

import { DATASETS, type Dataset, type Row, buildOperationalPrompt, selectionSummary, serviceError, safeCategory, transportError } from "@/lib/admin/copilot";

type CopilotReply = { ok: true; content: string } | { ok: false; error: string };

// Copilot chat goes through the ai-proxy edge function: staff-gated, and the
// provider (base URL / key / model) is resolved server-side from Mission
// Control's AI Provider settings — per-task `copilot` override, falling back
// to the global provider. The API key never reaches the browser.
//
// The failure is RETURNED, not flattened to null: "not signed in as staff",
// "no provider configured", "the provider refused" and "we gave up waiting"
// need different words in front of the user, and null made them all read as
// "AI did not respond — check your connection".
async function copilotChat(
  messages: AiMessage[],
  opts?: { temperature?: number; maxTokens?: number }
): Promise<CopilotReply> {
  try {
    const data = await edgeFetch<{ ok: boolean; content?: string; error?: string }>(
      "ai-proxy",
      {
        method: "POST",
        body: {
          messages,
          temperature: opts?.temperature,
          max_tokens: opts?.maxTokens,
        },
      }
    );
    if (data.ok && data.content) return { ok: true, content: data.content };
    return {
      ok: false,
      error: serviceError(data.error),
    };
  } catch (err) {
    return { ok: false, error: describeEdgeError(err) };
  }
}

/** Turn an edgeFetch throw into something a staff member can act on. */
function describeEdgeError(err: unknown): string {
  return transportError(err instanceof Error ? err.message : String(err), err instanceof EdgeTimeoutError);
}
import { cn } from "@/lib/utils";

// Minimal message shape for the ai-proxy payloads (role/content pairs).
type AiMessage = { role: "system" | "user" | "assistant"; content: string };

interface ChatEntry {
  role: "user" | "assistant";
  content: string;
  ts: number;
}

type TaskKey = "translate" | "reply" | "describe" | null;

const SYSTEM_PROMPT =
  "You are ChinaSuuq Copilot, an assistant for staff of ChinaSuuq, a China-to-Somalia sourcing marketplace. " +
  "Be concise and business-focused. When asked to write Somali (af-Soomaali), use natural Somali, not machine-literal. " +
  "Prices are USD; supplier prices CNY. Never invent logistics status, prices, or promises; clearly list missing details. Only suggest actions; never claim to execute them. Reply in plain text, no markdown headers.";

const TASKS: { key: Exclude<TaskKey, null>; label: string; icon: LucideIcon; placeholder: string; build: (input: string) => string }[] = [
  {
    key: "translate",
    label: "Translate to Somali",
    icon: Languages,
    placeholder: "Text to translate into Somali…",
    build: (input) => `Translate the following into Somali (af-Soomaali). Reply with the translation only.\n\n${input}`,
  },
  {
    key: "reply",
    label: "Draft customer reply",
    icon: MessageSquareText,
    placeholder: "Customer issue or question…",
    build: (input) =>
      `Draft a warm, professional customer support reply for this situation. Provide TWO versions: first in English, then in Somali (label them clearly). Situation: ${input}`,
  },
  {
    key: "describe",
    label: "Write product description",
    icon: PackageSearch,
    placeholder: "Product name + key specs (e.g. Wireless earbuds, BT 5.3, 89 CNY, MOQ 2)…",
    build: (input) =>
      `Write a short e-commerce product description for this China-sourced item: ${input}. Give an English version, then a Somali version (label them). Max 60 words each, customer-facing tone.`,
  },
];

export default function AdminAiPage() {
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTask, setActiveTask] = useState<TaskKey>(null);
  const [dataset, setDataset] = useState<Dataset>("orders");
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [copyError, setCopyError] = useState(false);
  const chosen = rows.filter(r => selected.includes(String(r.id)));
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat, busy]);

  const push = (role: ChatEntry["role"], content: string) =>
    setChat((c) => [...c, { role, content, ts: Date.now() }]);

  const ask = async (userText: string, promptText?: string, draft?: string, task?: TaskKey) => {
    if (!userText.trim() || busy) return;
    setError(null);
    setBusy(true);
    push("user", userText);
    const history: AiMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...chat.slice(-8).map((c) => ({ role: c.role, content: c.content }) as AiMessage),
      { role: "user", content: promptText ?? userText },
    ];
    try {
      const reply = await copilotChat(history, { temperature: 0.4, maxTokens: 1200 });
      if (reply.ok) push("assistant", reply.content);
      else { setError(reply.error); if (draft) { setInput(draft); setActiveTask(task ?? null); } }
    } catch {
      setError("Could not reach the copilot. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input;
    if (busy || !text.trim()) return;
    setInput("");
    // A quick-action task wraps the operator's text in its own instruction:
    // the button used to do nothing but change the placeholder, so "Translate
    // to Somali" sent the raw text and the model answered whatever it liked.
    const task = TASKS.find((t) => t.key === activeTask) ?? null;
    const display = task ? `[${task.label}] ${text}` : text;
    setActiveTask(null);
    ask(display, task ? task.build(text) : text, text, activeTask);
  };

  // Selection is local, and the AI sees only aggregate counts and totals,
  // never references, barcodes, IDs, customer records, notes or tracking codes.
  const loadRecords = async (source = dataset) => {
    if (loading || busy) return;
    setDataset(source); setRows([]); setSelected([]); setLoaded(false);
    setLoading(true); setLoadError(null);
    const def = DATASETS[source];
    try {
      const { data, error: dbErr } = await supabase.from(def.table)
        .select(def.fields).order(def.date, { ascending: false }).limit(20);
      if (dbErr || !data) throw new Error("read failed");
      const records=(data as unknown[]).filter((row):row is Row=>typeof row==="object"&&row!==null&&!Array.isArray(row)&&typeof (row as Row).id==="string");
      if(records.length!==data.length)throw new Error("invalid row response");
      setRows(records); setLoaded(true);
    } catch {
      setLoadError("Could not read records. Check your staff access or connection, then retry.");
    } finally { setLoading(false); }
  };
  const summarize = async () => {
    if (busy || loading || !chosen.length) return;
    setBusy(true); setError(null);
    push("user", `Summarize ${chosen.length} selected ${DATASETS[dataset].title.toLowerCase()} (aggregate only).`);
    try {
      const reply = await copilotChat([
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildOperationalPrompt(dataset, chosen) },
      ], { temperature: 0.3, maxTokens: 900 });
      if (reply.ok) push("assistant", reply.content);
      else setError(reply.error);
    } finally { setBusy(false); }
  };

  const startTask = (key: Exclude<TaskKey, null>) => {
    setActiveTask((current) => current === key ? null : key);
    composer.current?.focus();
  };

  const activeTaskDef = TASKS.find((t) => t.key === activeTask) ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10">
            <Sparkles className="h-5 w-5 text-brand-500" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-dark-900 dark:text-neutral-100">AI Copilot</h1>
            <p className="text-xs text-dark-900/60 dark:text-neutral-400">
              Operational insights · draft studio · Somali translation
            </p>
          </div>
        </div>
        {chat.length > 0 && (
          <button
            disabled={busy}
            onClick={() => { setChat([]); setError(null); setCopied(null); setCopyError(false); }}
            className="flex items-center gap-1.5 rounded-lg border border-dark-900/10 px-3 py-1.5 text-xs font-medium text-dark-900/70 transition hover:bg-dark-900/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      <section className="rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-white p-5 text-dark-900 dark:border-orange-500/30 dark:from-dark-800 dark:to-dark-900 dark:text-neutral-100">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-6 w-6 shrink-0 text-orange-600" />
          <div><h2 className="font-semibold">Operations briefing</h2><p className="mt-1 text-sm">Choose records, review the aggregate, then ask Copilot for risks and next steps. No identifiers or customer details are sent from this briefing.</p></div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {(["orders", "shipments", "warehouse"] as Dataset[]).map((key, i) => {
            const Icon = [ClipboardList, Truck, Package][i];
            return <button key={key} type="button" disabled={busy || loading} aria-pressed={dataset === key && loaded} onClick={() => loadRecords(key)} className={cn("flex min-h-12 items-center gap-2 rounded-xl border px-3 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50", dataset === key && loaded ? "border-brand-500 bg-brand-500/10" : "border-orange-200 bg-white dark:border-white/10 dark:bg-dark-900")}>
              <Icon className="h-4 w-4 text-orange-600" />{DATASETS[key].title}
            </button>;
          })}
        </div>
        {loading && <p role="status" className="mt-3 text-sm">Loading records…</p>}
        {loadError && <div role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{loadError} <button type="button" onClick={() => loadRecords()} className="inline-flex items-center gap-1 underline"><RefreshCw className="h-3 w-3" /> Retry</button></div>}
        {loaded && !rows.length && <p className="mt-3 text-sm">No recent records available for this source.</p>}
        {loaded && rows.length > 0 && <>
          <p className="mt-4 text-xs font-semibold">Latest {rows.length} records · select the ones to include</p>
          <div className="mt-2 max-h-48 overflow-auto rounded-xl border border-orange-200 bg-white p-2 dark:border-white/10 dark:bg-dark-900">
            {rows.map(row => <label key={String(row.id)} className="flex min-h-10 cursor-pointer items-center gap-3 border-b border-orange-100 px-2 text-sm last:border-0 dark:border-white/10">
              <input type="checkbox" checked={selected.includes(String(row.id))} disabled={busy} onChange={e => setSelected(old => e.target.checked ? [...old, String(row.id)] : old.filter(id => id !== String(row.id)))} className="h-5 w-5 accent-orange-600" />
              <span className="min-w-0 flex-1 break-all">{String(row[DATASETS[dataset].label] || "Record")}</span>
              <span className="text-xs capitalize">{safeCategory(row.status).replaceAll("_", " ")}</span>
            </label>)}
          </div>
          <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Preview exact aggregate sent ({chosen.length} selected)</summary><pre className="mt-1 whitespace-pre-wrap break-all rounded-lg bg-white p-3 dark:bg-dark-900">{JSON.stringify(selectionSummary(dataset, chosen), null, 2)}</pre></details>
          <button disabled={!chosen.length || busy} onClick={summarize} className="mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-dark-950 disabled:opacity-40"><Sparkles className="h-4 w-4" /> Generate briefing</button>
        </>}
      </section>
      <section aria-label="Draft studio" className="admin-card p-4">
        <h2 className="mb-1 font-semibold">Draft studio</h2>
        <p className="mb-3 text-xs text-dark-900/70 dark:text-neutral-300">Draft and copy only. Review messages before sharing; omit customer names, addresses and confidential information.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Copilot actions">
        {TASKS.map((t) => (
          <button key={t.key} aria-pressed={activeTask === t.key} onClick={() => startTask(t.key)} disabled={busy}
            className={cn("flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition disabled:opacity-50",
              activeTask === t.key ? "border-brand-500 bg-brand-500/10 text-orange-800 dark:text-orange-200" : "border-dark-900/10 bg-white text-dark-900/80 hover:border-brand-500/50 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-300")}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
        </div>
      </section>

      {/* Chat area */}
      <div ref={log} role="log" aria-label="Conversation" aria-live="polite" className="admin-card min-h-[200px] max-h-[60vh] overflow-y-auto overscroll-contain p-4">
        {chat.length === 0 && !busy && (
          <div className="flex h-full min-h-[146px] flex-col items-center justify-center gap-2 text-center">
            <Bot className="h-10 w-10 text-brand-500/40" />
            <p className="text-sm font-medium text-dark-900/70 dark:text-neutral-300">What do you need help with?</p>
            <p className="max-w-sm text-xs text-dark-900/50 dark:text-neutral-500">
              Select an action above or ask a question below. Check details before sharing a reply.
            </p>
          </div>
        )}
        <div className="flex flex-col gap-4">
          {chat.map((c, i) => (
            <div key={i} className={cn("flex gap-3", c.role === "user" && "flex-row-reverse")}>
              <div className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                c.role === "assistant" ? "bg-brand-500/10" : "bg-dark-900/5 dark:bg-white/5"
              )}>
                {c.role === "assistant"
                  ? <Bot className="h-4.5 w-4.5 text-brand-500" />
                  : <User className="h-4.5 w-4.5 text-dark-900/60 dark:text-neutral-400" />}
              </div>
              <div className={cn(
                "min-w-0 max-w-[80%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                c.role === "assistant"
                  ? "bg-warm-100 text-dark-900 dark:bg-dark-800 dark:text-neutral-100"
                  : "bg-dark-900 text-white dark:bg-brand-500 dark:text-dark-950"
              )}>
                {c.content}
                {c.role === "assistant" && <button type="button" onClick={async () => {
                  setCopyError(false);
                  try { await navigator.clipboard.writeText(c.content); setCopied(i); }
                  catch { setCopyError(true); }
                }} className="mt-3 flex min-h-9 items-center gap-1 rounded-lg border px-2 text-xs font-semibold"><Copy className="h-3.5 w-3.5" /> {copied === i ? "Copied" : "Copy response"}</button>}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/10">
                <Bot className="h-4.5 w-4.5 text-brand-500" />
              </div>
              <div className="flex items-center gap-2 rounded-2xl bg-warm-100 px-4 py-2.5 dark:bg-dark-800">
                <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                <span className="text-xs text-dark-900/60 dark:text-neutral-400">Thinking…</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {copyError && <p role="alert" className="text-sm">Clipboard unavailable. Select and copy the response manually.</p>}
      {/* Error */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</div>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          ref={composer}
          maxLength={6000}
          disabled={busy}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Message the copilot"
          placeholder={activeTaskDef ? activeTaskDef.placeholder : "Ask the copilot anything…"}
          className="h-11 min-w-0 flex-1 rounded-lg border border-dark-900/10 bg-white px-4 text-sm text-dark-900 outline-none transition placeholder:text-dark-900/40 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-100 dark:placeholder:text-neutral-500"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-500 text-dark-950 shadow-sm transition hover:brightness-110 disabled:opacity-40"
          aria-label="Send"
        >
          <Send className="h-4.5 w-4.5" />
        </button>
      </form>
    </div>
  );
}
