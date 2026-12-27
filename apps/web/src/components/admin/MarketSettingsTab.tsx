"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle, Calculator, Camera, CheckCircle2, ChevronDown, CircleDashed,
  Coins, Link2, LockKeyhole, RefreshCw, Search, ShieldCheck, Unplug, Wallet,
} from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/admin/ui";
import { MarketIcon, unifiedMarkets } from "@/components/admin/UnifiedMarkets";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { androidDownload } from "@/lib/androidDownload";
import { edgeFetch } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import styles from "./MarketSettingsTab.module.css";

const providers = ["apish", "apify"] as const;
type Provider = (typeof providers)[number];
const providerName = { apish: "API.SH", apify: "Apify" };
const methods = [
  { id: "text", name: "Keyword", Icon: Search },
  { id: "photo", name: "Sample photo", Icon: Camera },
  { id: "link", name: "Product link", Icon: Link2 },
] as const;
const states = {
  configured: "Staff pilot",
  "source-off": "Not connected",
  "allowance-stop": "Paused",
  "photo-off": "Photos off",
};
const status = z.enum(["configured", "source-off", "allowance-stop", "photo-off"]);
const units = z.number().int().nonnegative().safe();
const usageSchema = z.object({
  accounts: z.object({
    apish: z.object({ free: units.nullable() }),
    apify: z.object({ allowed: z.boolean(), used: z.number().nullable(), max: z.number().nullable() }),
  }),
  budgets: z.array(z.object({
    provider: z.enum(providers), granted: units, reserved: units, remaining: units,
    expiresAt: units.max(8640000000000000),
  })).max(providers.length).refine(rows => new Set(rows.map(row => row.provider)).size === rows.length),
  availability: z.array(z.object({
    market: z.enum(["1688", "alibaba", "yiwugo", "chinagoods"]),
    text: status, photo: status, link: status,
  })).max(unifiedMarkets.length).refine(rows => new Set(rows.map(row => row.market)).size === rows.length),
  sifalo: z.object({ sandbox: z.boolean(), walletSandbox: z.boolean() }).optional(),
});
type Usage = z.infer<typeof usageSchema>;
type Market = (typeof unifiedMarkets)[number]["id"];
type Method = (typeof methods)[number]["id"];

// Maximum reservations in millionths of USD per staff search.
const apifyCeilings: Record<Market, Partial<Record<Method, number>>> = {
  "1688": { text: 4000, photo: 2000, link: 10000 },
  alibaba: { text: 14000, photo: 12000, link: 14000 },
  yiwugo: {},
  chinagoods: { text: 4000, photo: 22000 },
};

function amount(provider: Provider, value: number) {
  if (provider === "apish") return value.toLocaleString("en-US") + (value === 1 ? " credit" : " credits");
  return (value / 1_000_000).toLocaleString("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
  });
}

const resultsSchema = z.object({
  ok: z.literal(true),
  items: z.array(z.object({
    id: z.string(), title: z.string(),
    url: z.string().regex(/^https:\/\/(?:[a-z0-9-]+\.)*(?:1688|alibaba|chinagoods)\.com\//i),
    currency: z.enum(["USD", "CNY"]), indicativeFrom: z.number().positive().nullable(),
  })).max(5),
  elapsed: units,
});
const errors: Record<string, string> = {
  busy: "Wait eight seconds between searches.",
  invalid_link: "Use the full product link from the selected marketplace.",
  invalid_keyword: "Enter a short product name without a URL.",
  provider_limit: "The provider reached its limit. Please try later.",
  "allowance-stop": "The free allowance is unavailable. Searches are paused.",
  stopped: "The pilot has stopped.",
  unverified_result: "We couldn’t verify the product details. Try another search.",
};
function PilotSearch({ usage, pending, refresh }: { usage: Usage; pending: boolean; refresh: () => void }) {
  const [market, setMarket] = useState<Market>("1688");
  const [kind, setKind] = useState<Method>("text");
  const [query, setQuery] = useState("school bag");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [items, setItems] = useState<z.infer<typeof resultsSchema>["items"]>([]);
  const enabled = usage.availability.find(row => row.market === market)?.[kind] === "configured";
  const cap = apifyCeilings[market][kind];
  const clear = () => { setMessage(""); setItems([]); };
  async function search() {
    if (busy || pending || !enabled || (kind !== "photo" && !query.trim())) return;
    clear();
    setBusy(true);
    try {
      const raw = await edgeFetch("marketplace-pilot", {
        method: "POST", timeoutMs: 112000,
        body: { action: "search", market, kind, query: kind === "photo" ? "" : query.trim() },
      });
      const data = resultsSchema.safeParse(raw);
      if (!data.success) {
        setMessage(errors[String(raw?.error)] || "Search unavailable. Check the provider status and try later.");
        return;
      }
      setItems(data.data.items);
      setMessage(data.data.items.length
        ? data.data.items.length + " found in " + (data.data.elapsed / 1000).toFixed(1) + "s. Confirm prices with the supplier."
        : "No matching products found.");
    } catch {
      setMessage("Search interrupted. Check the allowance before retrying.");
    } finally {
      setBusy(false);
      refresh();
    }
  }
  const field = "admin-input w-full min-w-0 rounded-xl border p-3";
  return (
    <section className="admin-card grid gap-4 p-5" aria-labelledby="pilot-search">
      <div className={styles.row}>
        <h2 id="pilot-search">Live search · Staff only</h2>
        <strong>{amount("apify", usage.budgets[0]?.remaining ?? 0)} pilot allowance left</strong>
      </div>
      <p>Apify receives your search. Use public product details only. Customers still see the local catalogue.</p>
      <form onSubmit={event => { event.preventDefault(); void search(); }}
        className="grid min-w-0 items-end gap-3 md:grid-cols-[1fr_1fr_2fr_auto]">
        <label className="grid min-w-0 gap-1">Marketplace
          <select className={field} value={market} disabled={busy} onChange={event => {
            const id = event.target.value as Market;
            setMarket(id);
            if (kind === "link") { setKind("text"); setQuery(""); }
            clear();
          }}>
            {unifiedMarkets.map(({ id, name }) => <option key={id} disabled={id === "yiwugo"} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">Search by
          <select className={field} value={kind} disabled={busy} onChange={event => {
            setKind(event.target.value as Method); setQuery(""); clear();
          }}>
            {methods.map(({id, name}) => <option key={id} value={id} disabled={!apifyCeilings[market][id]}>{name}</option>)}
          </select>
        </label>
        {kind === "photo" ? <p className="py-3">Public sample · Yoga pad</p> :
          <label className="grid min-w-0 gap-1">{kind === "link" ? "Full product link" : "Product name"}
            <input required value={query} disabled={busy} className={field} autoComplete="off"
              maxLength={kind === "text" ? 90 : 2048} placeholder={kind === "text" ? "school bag" : "https://…"}
              onChange={e => { setQuery(e.target.value); clear(); }} />
          </label>}
        <button type="submit" disabled={!enabled || busy || pending || (kind !== "photo" && !query.trim())}
          className="admin-btn-primary disabled:opacity-60"><Search size={16} aria-hidden />{busy ? "Searching…" : "Search"}</button>
      </form>
      <p role="status">{busy ? "Waiting for the marketplace. This can take up to 90 seconds." :
        message || (!enabled ? "Search paused. Check the provider allowance below." :
        "Reserves up to " + amount("apify", cap ?? 0) + " in free credits per search, including unsuccessful requests.")}</p>
      {items.length > 0 && <ul className="grid min-w-0 gap-3">
        {items.map(item => <li key={item.id} className="grid min-w-0 gap-1 border-t pt-3">
          <a className="break-words font-semibold underline" href={item.url} target="_blank" rel="noopener noreferrer">{item.title} ↗</a>
          <span>{item.indicativeFrom ? "From " + item.currency + " " + item.indicativeFrom : "Request price"} · {item.id}</span>
        </li>)}
      </ul>}
    </section>
  );
}

function SearchMatrix({ usage, pending }: { usage: Usage | null; pending: boolean }) {
  const [estimate, setEstimate] = useState(false);
  const [requests, setRequests] = useState(1);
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
          <span>YiwuGo awaits written permission. ChinaGoods link lookup is off pending verification.</span>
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

                const value = row?.[method];
                return (
                  <div key={method} role="cell">
                    <span className={styles.mobileLabel}>{label}</span>
                    {estimate ? <strong>{ceiling ? amount("apify", requests * ceiling) : "—"}</strong> : (
                      <span className={styles.status} data-state={value}>
                        {value ? states[value] : pending ? "Checking…" : "Unverified"}
                      </span>
                    )}
                    <small>{ceiling ? "Apify" : "Off"}</small>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className={styles.caption}>
        {estimate
          ? "Maximum reservations for three keyword results, five sample photo results or one linked product per request. Estimates run locally."
          : "Staff pilot means a method is available for private tests. Refresh checks balances without running a search."}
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
        ["Check provider balances", "Apify powers the staff pilot. API.SH stays on standby. Check its free credits before routing any searches there."],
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

export function MarketSettingsTab() {
  const perms = useAdminPermissions();
  const access: Access = perms.loading ? "checking" :
    perms.isSuperAdmin || (perms.configured && !perms.checksFailed && perms.grants.has("manage_roles"))
      ? "admin" : perms.checksFailed ? "failed" : "restricted";
  // A change in privileges must discard any previous balances and pending confirmation.
  return <MarketControls key={access} access={access} recheck={perms.reload} />;
}

function MarketControls({ access, recheck }: {
  access: Access; recheck: () => void;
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

    let failure = provider
      ? "Couldn’t confirm the stop. Refresh to check the provider before trying again."
      : "Couldn’t load marketplace settings. Refresh to try again.";
    try {
      const raw = await edgeFetch("marketplace-pilot", {
        method: "POST", timeoutMs: 25000,
        body: provider ? { action: "stop", provider } : { action: "read" },
      });
      if (raw?.error === "permission_denied") failure = "Sign in with marketplace management access.";
      const data = usageSchema.parse(raw);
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
    {access === "admin" && (
      <button type="button" className="admin-btn-primary disabled:opacity-60" disabled={!!pending} onClick={() => submit()}>
        <RefreshCw size={15} className={pending === "read" ? "animate-spin" : ""} aria-hidden />Refresh
      </button>
    )}
  </>;

  return (
    <div className={styles.root}>
      <PageHeader title="Unified search" className="mb-0"
        subtitle={"ChinaSuuq " + androidDownload.version + " · Marketplace setup and usage"}
        actions={actions} />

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
      {usage && access === "admin" && <PilotSearch usage={usage} pending={!!pending} refresh={() => submit()} />}
      <div className={styles.panels}>
        <SearchMatrix usage={usage} pending={access === "checking" || !!pending} />
        <SetupChecklist />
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
                  <span>{provider === "apish" ? "Standby" : usage?.accounts.apify.allowed && budget?.remaining ? "Free pilot" : "Inactive"}</span>
                </div>
                <p>{provider === "apish" ? "No searches routed to this account." : usage?.accounts.apify.used != null && usage.accounts.apify.max != null ? "$" + usage.accounts.apify.used.toFixed(4) + " used across the account out of $" + usage.accounts.apify.max.toFixed(2) : "Account usage unavailable."}</p>
                {!budget ? (
                  <div className={styles.noBudget}>
                    <CircleDashed size={16} aria-hidden />
                    {usage ? (provider === "apish" && usage.accounts.apish.free != null ? amount("apish", usage.accounts.apish.free) + " free" : "Balance unavailable") : access === "restricted" || access === "failed"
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

      {usage?.sifalo && (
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
