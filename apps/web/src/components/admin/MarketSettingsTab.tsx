"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { SectionCard } from "@/components/admin/ui";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { MarketIcon, unifiedMarkets } from "@/components/admin/UnifiedMarkets";

const providers = ["apish", "apify"] as const;
type Provider = (typeof providers)[number];
const providerName = { apish: "API.SH", apify: "Apify" };
const methods = { text: "Keyword", photo: "Photo", link: "Product link" } as const;
const states: Record<string, string> = {
  configured: "Configured",
  "source-off": "Not connected",
  "allowance-stop": "No allowance",
  "photo-off": "Photos off",
};

const units = z.number().int().nonnegative();
const usageSchema = z.object({
  budgets: z.array(z.object({
    provider: z.enum(providers), granted: units, reserved: units, remaining: units,
    expiresAt: z.number().int().nonnegative().max(8640000000000000),
  })),
  availability: z.array(z.object({
    market: z.enum(["1688", "alibaba", "yiwugo", "chinagoods"]),
    text: z.string(), photo: z.string(), link: z.string(),
  })),
  sifalo: z.object({ sandbox: z.boolean(), walletSandbox: z.boolean() }),
});
type Usage = z.infer<typeof usageSchema>;

function amount(provider: Provider, value: number) {
  if (provider === "apish") return value.toLocaleString("en-US") + (value === 1 ? " credit" : " credits");
  // Apify reserves integer millionths of a dollar. Keep even a single unit visible.
  return (value / 1_000_000).toLocaleString("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
}

function Status({ ready, label }: { ready: boolean; label: string }) {
  return (
    <span className={cn(
      "inline-flex max-w-full items-center gap-1.5 rounded-xl px-2 py-1 text-xs font-semibold",
      ready ? "bg-emerald-50 text-emerald-800" : "bg-dark-50 text-dark-900/70"
    )}>
      <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", ready ? "bg-emerald-600" : "bg-dark-900/40")} />
      {label}
    </span>
  );
}

export function MarketSettingsTab() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [pending, setPending] = useState<"read" | Provider | null>("read");
  const [confirming, setConfirming] = useState<Provider | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async (provider?: Provider) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const timeout = setTimeout(() => controller.abort(), 20000);
    let failure = provider
      ? "Couldn’t confirm the stop. Refresh to check the provider before trying again."
      : "Couldn’t load marketplace settings. Refresh to try again.";
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (error || !session?.access_token) {
        failure = "Sign in again to view marketplace settings.";
        throw new Error();
      }
      if (active.current !== controller) return;
      const response = await fetch("/api/admin/marketplace-usage", {
        method: "POST", mode: "same-origin", cache: "no-store", redirect: "error",
        signal: controller.signal,
        headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify(provider ? { action: "stop", provider } : { action: "read" }),
      });
      if (!response.ok) {
        if ([404, 405, 503].includes(response.status)) failure = "Marketplace usage is not configured on the server.";
        if (response.status === 401) failure = "Sign in again to view marketplace settings.";
        if (response.status === 403) failure = "You don’t have permission to manage marketplaces.";
        throw new Error();
      }
      const data = usageSchema.parse(await response.json());
      if (active.current !== controller) return;
      if (provider && data.budgets.some((b) => b.provider === provider && b.remaining > 0)) {
        throw new Error();
      }
      setUsage(data);
      setNotice(provider ? { error: false, text: providerName[provider] + " searches stopped." } : null);
    } catch {
      if (active.current !== controller) return;
      setUsage(null);
      setNotice({ error: true, text: failure });
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setPending(null);
      }
    }
  }, []);

  useLoaderEffect(() => load(), [load]);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function submit(provider?: Provider) {
    if (active.current || (provider && confirming !== provider)) return;
    setConfirming(null);
    setNotice(null);
    setPending(provider ?? "read");
    void load(provider);
  }

  return (
    <div className="space-y-6" aria-busy={pending !== null}>
      <SectionCard
        title="Marketplace search"
        subtitle="Availability by search method"
        bodyClassName="space-y-4"
        actions={
          <button type="button" className="admin-btn-outline h-9 disabled:opacity-50" disabled={!!pending} onClick={() => submit()}>
            <RefreshCw className={cn("h-4 w-4", pending === "read" && "animate-spin")} aria-hidden />
            Refresh
          </button>
        }
      >
        {notice && (
          <div
            role={notice.error ? "alert" : "status"}
            className={cn("flex items-center gap-2 rounded-xl p-3 text-sm",
              notice.error ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800")}
          >
            {notice.error ? <AlertCircle size={17} className="shrink-0" /> : <CheckCircle2 size={17} className="shrink-0" />}
            {notice.text}
          </div>
        )}
        {pending && !usage && (
          <p role="status" className="flex items-center gap-2 text-sm text-dark-900/70">
            <Loader2 size={17} className="animate-spin" /> Loading marketplace settings…
          </p>
        )}
        {!pending && (
          <div className="divide-y divide-[var(--admin-border)]">
            {unifiedMarkets.map(({id, name}) => {
              const row = usage?.availability.find(entry => entry.market === id);
              return (
              <div key={id} className="grid gap-3 py-4 sm:grid-cols-4 sm:items-center">
                <h3 className="flex items-center gap-2 text-sm font-bold text-dark-900"><MarketIcon market={id} />{name}</h3>
                {(["text", "photo", "link"] as const).map((method) => (
                  <div key={method} className="flex min-w-0 items-center justify-between gap-1 sm:flex-col sm:items-start">
                    <span className="text-xs font-medium text-dark-900/60">{methods[method]}</span>
                    <Status ready={row?.[method] === "configured"} label={row ? states[row[method]] ?? "Unavailable" : "Unverified"} />
                  </div>
                ))}
              </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {usage && (
        <>
          <SectionCard
            title="Provider allowances"
            subtitle="Reservations reduce the remaining allowance. Final provider charges may differ."
          >
            <div className="grid gap-4 lg:grid-cols-2">
              {providers.map((provider) => {
                const budget = usage.budgets.find((row) => row.provider === provider);
                const name = providerName[provider];
                const format = (value: number) => amount(provider, value);
                return (
                  <article key={provider} className="min-w-0 rounded-2xl border border-dark-900/10 bg-warm-50 p-4">
                    <h3 className="font-bold text-dark-900">{name}{provider === "apify" && " · USD"}</h3>
                    {!budget ? (
                      <p className="mt-3 text-sm text-dark-900/70">No allowance configured.</p>
                    ) : (
                      <>
                        <p className="mt-3 text-xs font-semibold text-dark-900/70">Remaining</p>
                        <p className="mt-1 break-words text-2xl font-bold tabular-nums text-dark-900">{format(budget.remaining)}</p>
                        <progress
                          aria-label={name + " allowance reserved"}
                          className="my-3 block h-2 w-full overflow-hidden rounded-full accent-orange-500"
                          value={budget.reserved} max={budget.granted || 1}
                        />
                        <dl className="space-y-2 text-sm text-dark-900/75">
                          {(["granted", "reserved"] as const).map((field) => (
                            <div key={field} className="flex flex-wrap justify-between gap-1">
                              <dt className="capitalize">{field}</dt><dd className="font-semibold tabular-nums">{format(budget[field])}</dd>
                            </div>
                          ))}
                          <div className="flex flex-wrap justify-between gap-1">
                            <dt>Expiry</dt>
                            <dd>{new Date(budget.expiresAt).toLocaleString("en-US", {
                              month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
                            })}</dd>
                          </div>
                        </dl>
                        {confirming === provider ? (
                          <div role="group" aria-label={"Confirm stopping " + name} className="mt-4 rounded-xl border border-red-200 bg-white p-3">
                            <p className="text-sm font-semibold text-dark-900">Stop {name} searches?</p>
                            <p className="mt-1 text-xs leading-5 text-dark-900/70">
                              This sets the remaining allowance to zero. You can’t undo it here. Requests already in progress may finish.
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button type="button" className="admin-btn-outline h-9" onClick={() => setConfirming(null)}>Cancel</button>
                              <button type="button" className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white"
                                onClick={() => submit(provider)}>Confirm stop</button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button" disabled={!!pending || !budget.remaining}
                            onClick={() => setConfirming(provider)}
                            className="mt-4 rounded-full border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {pending === provider ? "Stopping…" : budget.remaining ? "Stop " + name : "No remaining allowance"}
                          </button>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard title="Sifalo sandbox" subtitle="Server configuration only. No payment is initiated.">
            <div className="grid gap-3 sm:grid-cols-2">
              {([["Sifalo", usage.sifalo.sandbox], ["Wallet", usage.sifalo.walletSandbox]] as const).map(([label, ready]) => (
                <div key={label} className="flex flex-wrap items-center gap-2 rounded-xl border border-dark-900/10 p-4">
                  <ShieldCheck className="h-4 w-4 text-dark-900/60" aria-hidden />
                  <span className="mr-auto text-sm font-semibold">{label}</span>
                  <Status ready={ready} label={ready ? "Sandbox configured" : "Not configured"} />
                </div>
              ))}
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
