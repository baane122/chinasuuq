"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle, ArrowUpRight, Calculator, Camera, CheckCircle2, ChevronDown, CircleDashed,
  Coins, Link2, LockKeyhole, RefreshCw, Search, ShieldCheck, Store, Unplug, Wallet,
} from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/admin/ui";
import { MarketIcon, unifiedMarkets } from "@/components/admin/UnifiedMarkets";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { androidDownload } from "@/lib/androidDownload";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import styles from "./MarketSettingsTab.module.css";

const providers = ["apish", "apify"] as const;
type Provider = (typeof providers)[number];
const providerName = { apish: "API.SH", apify: "Apify" };
const methods = [
  { id: "text", name: "Keyword", Icon: Search },
  { id: "photo", name: "Photo", Icon: Camera },
  { id: "link", name: "Product link", Icon: Link2 },
] as const;
const states = {
  configured: "Configured",
  "source-off": "Not connected",
  "allowance-stop": "No allowance",
  "photo-off": "Photos off",
};
const status = z.enum(["configured", "source-off", "allowance-stop", "photo-off"]);
const units = z.number().int().nonnegative().safe();
const usageSchema = z.object({
  budgets: z.array(z.object({
    provider: z.enum(providers), granted: units, reserved: units, remaining: units,
    expiresAt: units.max(8640000000000000),
  })).max(providers.length).refine(rows => new Set(rows.map(row => row.provider)).size === rows.length),
  availability: z.array(z.object({
    market: z.enum(["1688", "alibaba", "yiwugo", "chinagoods"]),
    text: status, photo: status, link: status,
  })).max(unifiedMarkets.length).refine(rows => new Set(rows.map(row => row.market)).size === rows.length),
  sifalo: z.object({ sandbox: z.boolean(), walletSandbox: z.boolean() }),
});
type Usage = z.infer<typeof usageSchema>;
type Market = (typeof unifiedMarkets)[number]["id"];
type Method = (typeof methods)[number]["id"];

// Mirror the service's default five-result reservation plan. A link targets one product.
// Integer millionths of USD keep small Apify reservations exact.
const apifyCeilings: Record<Market, Partial<Record<Method, number>>> = {
  "1688": { photo: 200 * 5 },
  alibaba: {},
  yiwugo: { text: 800 * 5, photo: 10_050, link: 800 },
  chinagoods: { text: 50 + 880 * 5, photo: 20_050, link: 50 + 880 },
};

function amount(provider: Provider, value: number) {
  if (provider === "apish") return value.toLocaleString("en-US") + (value === 1 ? " credit" : " credits");
  return (value / 1_000_000).toLocaleString("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
}

function SearchMatrix({ usage, pending }: { usage: Usage | null; pending: boolean }) {
  const [estimate, setEstimate] = useState(false);
  const [requests, setRequests] = useState(100);
  return (
    <section aria-labelledby="search-methods" className={"admin-card " + styles.matrix}>
      <header className={styles.row}>
        <h2 id="search-methods">Search methods</h2>
        <div className={styles.switch} role="group" aria-label="View search methods">
          <button type="button" aria-pressed={!estimate} onClick={() => setEstimate(false)}>Server status</button>
          <button type="button" aria-pressed={estimate} onClick={() => setEstimate(true)}>
            <Calculator size={14} aria-hidden /> Estimate
          </button>
        </div>
      </header>
      {estimate ? (
        <label className={styles.quantity}>
          Requests per method
          <input type="range" min={1} max={1000} value={requests}
            onChange={e => setRequests(e.currentTarget.valueAsNumber)} />
          <output>{requests.toLocaleString("en-US")}</output>
        </label>
      ) : (
        <div className={styles.simulated}>
          <CheckCircle2 size={16} aria-hidden />
          <span>All 12 methods passed simulated tests. Live products still need verification.</span>
        </div>
      )}
      <div role="table" aria-label={estimate ? "Estimated reservations" : "Marketplace availability"}>
        <div role="row" className={styles.columns}>
          <span role="columnheader">Marketplace</span>
          {methods.map(({ id, name, Icon }) => (
            <span role="columnheader" key={id}><Icon size={14} aria-hidden />{name}</span>
          ))}
        </div>
        {unifiedMarkets.map(({ id, name }) => {
          const row = usage?.availability.find(entry => entry.market === id);
          return (
            <div key={id} role="row" className={styles.market}>
              <h3 role="rowheader"><MarketIcon market={id} size={32} />{name}</h3>
              {methods.map(({ id: method, name: label }) => {
                const ceiling = apifyCeilings[id][method];
                const provider = ceiling === undefined ? "apish" : "apify";
                const value = row?.[method];
                return (
                  <div key={method} role="cell">
                    <span className={styles.mobileLabel}>{label}</span>
                    {estimate ? <strong>{amount(provider, requests * (ceiling ?? 1))}</strong> : (
                      <span className={styles.status} data-state={value}>
                        {value ? states[value] : pending ? "Checking…" : "Unverified"}
                      </span>
                    )}
                    <small>{providerName[provider]}</small>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className={styles.caption}>
        {estimate
          ? "Estimated maximum reservation for each method at the default five-result limit. Product links target one item. This calculator runs locally."
          : "Configured means the server has credentials, permissions enabled and allowance. Refresh checks the server without searching for products or spending credits."}
      </p>
    </section>
  );
}

function SetupChecklist() {
  return (
    <aside className={"admin-card " + styles.setup} aria-labelledby="setup-title">
      <h2 id="setup-title"><ShieldCheck size={19} aria-hidden /> Setup checklist</h2>
      <p>Before customers can search live products</p>
      {[
        ["Connect provider accounts", "Create or verify API.SH and Apify accounts. Keep credentials on the server. Connect the admin usage endpoint to the private marketplace service."],
        ["Confirm marketplace rights", "Verify commercial search and listing permissions for each marketplace. Get written authorization from YiwuGo. Check image display rights separately."],
        ["Set spending limits", "Disable paid overages and automatic recharges. Confirm the free balance and set an expiry for each allowance before enabling a source."],
        ["Approve photo search", "Require customer consent and approve temporary photo hosting before enabling each marketplace’s photo search."],
        ["Verify the mobile app", "Set the approved HTTPS marketplace address in the mobile build. Test keyword, photo and product link searches on a device. Without an address the app uses the local catalogue."],
      ].map(([step, detail], index) => (
        <details key={step} open={index === 0}>
          <summary><span>{index + 1}</span>{step}<ChevronDown size={15} aria-hidden /></summary>
          <p>{detail}</p>
        </details>
      ))}
    </aside>
  );
}

type Access = "checking" | "restricted" | "failed" | "admin";

export function MarketSettingsTab({ standalone = false }: { standalone?: boolean }) {
  const perms = useAdminPermissions();
  const access: Access = perms.loading ? "checking" :
    perms.isSuperAdmin || (perms.configured && !perms.checksFailed && perms.grants.has("manage_roles"))
      ? "admin" : perms.checksFailed ? "failed" : "restricted";
  // A change in privileges must discard any previous balances and pending confirmation.
  return <MarketControls key={access} standalone={standalone} access={access} recheck={perms.reload} />;
}

function MarketControls({ standalone, access, recheck }: {
  standalone: boolean; access: Access; recheck: () => void;
}) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [pending, setPending] = useState<"read" | Provider | null>(access === "admin" ? "read" : null);
  const [confirming, setConfirming] = useState<Provider | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const active = useRef<AbortController | null>(null);

  const load = useCallback(async (provider?: Provider) => {
    if (access !== "admin" || active.current) return;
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
        if (!provider && [404, 405].includes(response.status)) failure = "The admin usage endpoint is missing. Connect it to the marketplace service.";
        if (!provider && response.status === 503) {
          const reason = await response.json().catch(() => null);
          failure = reason?.error === "setup_required"
            ? "Marketplace usage is not configured on the server. Check the private service connection."
            : "The marketplace service is unavailable. Live status and balances can’t be checked.";
        }
        if (response.status === 401) failure = "Sign in again to view marketplace settings.";
        if (response.status === 403) failure = "You don’t have permission to manage marketplaces.";
        throw new Error();
      }
      const data = usageSchema.parse(await response.json());
      if (active.current !== controller) return;
      if (provider && data.budgets.find(b => b.provider === provider)?.remaining !== 0) throw new Error();
      setUsage(data);
      setCheckedAt(new Date());
      setNotice(provider ? { error: false, text: providerName[provider] + " searches stopped." } : null);
    } catch {
      if (active.current !== controller) return;
      setUsage(null);
      setCheckedAt(null);
      setNotice({ error: true, text: failure });
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setPending(null);
      }
    }
  }, [access]);

  useLoaderEffect(() => load(), [load]);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function submit(provider?: Provider) {
    if (access !== "admin" || active.current || (provider && confirming !== provider)) return;
    setConfirming(null);
    setNotice(null);
    setPending(provider ?? "read");
    void load(provider);
  }

  const actions = <>
    {standalone ? (
      <Link href="/admin/marketplaces/" className="admin-btn-outline"><Store size={16} aria-hidden />Seller accounts</Link>
    ) : (
      <Link href="/admin/market-search/" className="admin-btn-outline">Open unified search<ArrowUpRight size={16} aria-hidden /></Link>
    )}
    {access === "admin" && (
      <button type="button" className="admin-btn-primary disabled:opacity-60" disabled={!!pending} onClick={() => submit()}>
        <RefreshCw size={15} className={pending === "read" ? "animate-spin" : ""} aria-hidden />Refresh
      </button>
    )}
  </>;

  return (
    <div className={styles.root}>
      {standalone ? (
        <PageHeader title="Unified search" className="mb-0"
          subtitle={"ChinaSuuq " + androidDownload.version + " · Marketplace setup and usage"}
          actions={actions} />
      ) : <div className={styles.row}><h2>Marketplace search</h2><div className="flex flex-wrap gap-2">{actions}</div></div>}

      {notice && (
        <div role={notice.error ? "alert" : "status"} className={styles.notice} data-success={!notice.error}>
          {notice.error ? <Unplug size={17} aria-hidden /> : <CheckCircle2 size={17} aria-hidden />}
          {notice.text}
        </div>
      )}
      {access === "restricted" && (
        <p className={styles.notice} role="status">
          <LockKeyhole size={16} aria-hidden />Your role can review setup and estimates. Live status, balances and controls require administrator access.
        </p>
      )}
      {access === "failed" && (
        <div className={styles.notice} role="alert">
          <AlertCircle size={16} aria-hidden />Couldn’t verify your permissions.
          <button type="button" className="underline" onClick={recheck}>Check again</button>
        </div>
      )}
      <div className={styles.panels}>
        <SearchMatrix usage={usage} pending={access === "checking" || !!pending} />
        {standalone && <SetupChecklist />}
      </div>

      <section className={styles.accounts} aria-labelledby="provider-allowances" aria-busy={!!pending}>
        <header>
          <div className={styles.row}>
            <h2 id="provider-allowances">Provider allowances</h2>
            <span role="status">{pending === "read" ? "Checking server…" : checkedAt && (
              <time dateTime={checkedAt.toISOString()}>Checked {checkedAt.toLocaleTimeString("en-US")}</time>
            )}</span>
          </div>
          <p>Caps are limits set by ChinaSuuq. Verify free monthly allowances with each provider. Actual charges may differ from reservations.</p>
        </header>
        <div className={styles.providers}>
          {providers.map(provider => {
            const budget = usage?.budgets.find(row => row.provider === provider);
            const name = providerName[provider];
            const format = (value: number) => amount(provider, value);
            const Icon = provider === "apish" ? Coins : Wallet;
            return (
              <article key={provider} aria-label={name} className={"admin-card " + styles.account}>
                <div className={styles.row}>
                  <h3><Icon size={20} aria-hidden />{name}</h3>
                  <span>Cap · {provider === "apish" ? "1,000 credits" : "$5.00 USD"}</span>
                </div>
                <p>{provider === "apish" ? "Alibaba.com and 1688 keyword and link searches" : "1688 photo search, YiwuGo and ChinaGoods"}</p>
                {!budget ? (
                  <div className={styles.noBudget}>
                    <CircleDashed size={16} aria-hidden />
                    {usage ? "No allowance configured." : access === "restricted" || access === "failed"
                      ? "Balance restricted" : pending || access === "checking" ? "Checking allowance…" : "Balance unavailable"}
                  </div>
                ) : (
                  <>
                    <div className={styles.balance}>
                      <strong>{format(budget.remaining)}</strong> remaining
                    </div>
                    <progress aria-label={name + " allowance reserved"} value={budget.reserved} max={budget.granted || 1} />
                    <dl>
                      {(["granted", "reserved"] as const).map(field => (
                        <div key={field}><dt className="capitalize">{field}</dt><dd>{format(budget[field])}</dd></div>
                      ))}
                      <div>
                        <dt>Expiry</dt>
                        <dd>{new Date(budget.expiresAt).toLocaleString("en-US", {
                          month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
                        })}</dd>
                      </div>
                    </dl>
                    {confirming === provider ? (
                      <div role="group" aria-label={"Confirm stopping " + name} className={styles.confirm}>
                        <strong>Stop {name} searches?</strong>
                        <p>This sets the remaining allowance to zero. You can’t undo it here. Requests already in progress may finish.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" className="admin-btn-outline" onClick={() => setConfirming(null)}>Cancel</button>
                          <button type="button" className="rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white"
                            onClick={() => submit(provider)}>Confirm stop</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" disabled={!!pending || !budget.remaining}
                        onClick={() => setConfirming(provider)} className={"admin-btn-outline " + styles.stop}>
                        {pending === provider ? "Stopping…" : budget.remaining ? "Stop " + name : "No remaining allowance"}
                      </button>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {usage && (
        <section className={"admin-card " + styles.sandbox} aria-label="Sifalo sandbox">
          <h2>Sifalo sandbox</h2>
          {([["Sifalo", usage.sifalo.sandbox], ["Wallet", usage.sifalo.walletSandbox]] as const).map(([label, ready]) => (
            <span key={label}>{label} · {ready ? "Sandbox configured" : "Not configured"}</span>
          ))}
          <small>No payment is initiated.</small>
        </section>
      )}
    </div>
  );
}
