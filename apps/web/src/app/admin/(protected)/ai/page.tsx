"use client";

import { useState, useRef, useEffect } from "react";
import { Sparkles, Send, Trash2, Loader2, Bot, User, FileText, Languages, PackageSearch, MessageSquareText } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { supabase, edgeFetch, EdgeTimeoutError } from "@/lib/supabase";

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
      error: data.error
        ? `The AI service refused the request: ${data.error}`
        : "The AI service answered without any content.",
    };
  } catch (err) {
    return { ok: false, error: describeEdgeError(err) };
  }
}

/** Turn an edgeFetch throw into something a staff member can act on. */
function describeEdgeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof EdgeTimeoutError) {
    return "The AI took too long and the request was abandoned. Try again, or ask for a shorter answer.";
  }
  if (/non-JSON response \((401|403)\)/.test(message)) {
    return "The AI proxy refused this session (401/403). Sign in again as staff, then retry.";
  }
  if (/non-JSON response \(404\)/.test(message)) {
    return "The ai-proxy function is not deployed on this project (404).";
  }
  if (/Failed to fetch|NetworkError|ECONNRESET|Load failed/i.test(message)) {
    return "Could not reach the AI service — check your connection and try again.";
  }
  return `AI request failed: ${message}`;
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
  "Prices are USD; supplier prices CNY. Reply in plain text, no markdown headers.";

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
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat, busy]);

  const push = (role: ChatEntry["role"], content: string) =>
    setChat((c) => [...c, { role, content, ts: Date.now() }]);

  const ask = async (userText: string, promptText?: string) => {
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
      else setError(reply.error);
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
    ask(display, task ? task.build(text) : text);
  };

  /* One-click: summarize last 20 orders from live data */
  const summarizeOrders = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    push("user", "Summarize my latest orders.");
    try {
      const { data, error: dbErr } = await supabase
        .from("orders")
        .select("reference,status,total_usd,shipping_method,payment_status,created_at")
        .order("created_at", { ascending: false })
        .limit(20);
      if (dbErr || !data) throw new Error("db");
      if (!data.length) {
        push("assistant", "There are no recent orders to summarize.");
        return;
      }
      const reply = await copilotChat(
        [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content:
              "Here are the latest orders as JSON. Give a concise business summary: total value, status breakdown, payment risks, and 2 recommended actions.\n\n" +
              JSON.stringify(data),
          },
        ],
        { temperature: 0.3, maxTokens: 900 }
      );
      if (reply.ok) push("assistant", reply.content);
      else setError(reply.error);
    } catch {
      setError("Could not load orders for summarization — the orders table could not be read.");
    } finally {
      setBusy(false);
    }
  };

  const startTask = (key: Exclude<TaskKey, null>) => {
    setActiveTask((current) => current === key ? null : key);
    composer.current?.focus();
  };

  const activeTaskDef = TASKS.find((t) => t.key === activeTask) ?? null;

  return (
    <div className="flex h-[calc(100dvh-132px)] min-h-[540px] flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/10">
            <Sparkles className="h-5 w-5 text-brand-500" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-dark-900 dark:text-neutral-100">AI Copilot</h1>
            <p className="text-xs text-dark-900/60 dark:text-neutral-400">
              Order summaries, customer replies and Somali translations
            </p>
          </div>
        </div>
        {chat.length > 0 && (
          <button
            disabled={busy}
            onClick={() => { setChat([]); setError(null); }}
            className="flex items-center gap-1.5 rounded-lg border border-dark-900/10 px-3 py-1.5 text-xs font-medium text-dark-900/70 transition hover:bg-dark-900/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Copilot actions">
        <button
          onClick={summarizeOrders}
          disabled={busy}
          className="flex items-center gap-2 min-h-10 rounded-lg bg-brand-500 px-3.5 py-2 text-xs font-semibold text-dark-950 shadow-sm transition hover:brightness-110 disabled:opacity-50"
        >
          <FileText className="h-4 w-4" /> Summarize orders
        </button>
        {TASKS.map((t) => (
          <button
            key={t.key}
            aria-pressed={activeTask === t.key}
            onClick={() => startTask(t.key)}
            disabled={busy}
            className={cn(
              "flex min-h-10 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50",
              activeTask === t.key
                ? "border-brand-500 bg-brand-500/10 text-brand-700"
                : "border-dark-900/10 bg-white text-dark-900/80 hover:border-brand-500/50 dark:border-white/10 dark:bg-dark-900 dark:text-neutral-300"
            )}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {/* Chat area */}
      <div ref={log} role="log" aria-label="Conversation" aria-live="polite" className="admin-card min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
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

      {/* Error */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</div>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          ref={composer}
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
