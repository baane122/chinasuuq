"use client";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Loader2, Save, RefreshCw, CheckCircle2, AlertCircle, Smartphone, Plane, Ship, Truck } from "lucide-react";
import { z } from "zod";
import { androidDownload } from "@/lib/androidDownload";
import { checkoutFreight, estimateLine } from "./checkoutFreight";
import { AiSettingsTab } from "@/components/admin/AiSettingsTab";
import { MarketSettingsTab } from "@/components/admin/MarketSettingsTab";
import { allowed, useAdminPermissions } from "@/lib/admin/permissions";
import { PageHeader, SectionCard, Field } from "@/components/admin/ui";
import { adminErrorMessage, saveExchangeRate } from "@/lib/admin/supabase-data";
import {
  DEFAULT_CNY_PER_USD,
  DEFAULT_SOS_PER_USD,
  derivedReadout,
  getFxRates,
  invalidateFx,
  normalizeCnyPerUsd,
} from "@/lib/fx";

const tabs = ["General", "Currency", "Shipping", "Staff", "System Health", "AI Provider", "Marketplaces"] as const;

// ONE number to manage: how many yuan make one dollar. The shilling rate is not
// an owner setting — the checkout display keeps using the fixed 530 SOS per $1
// row in `exchange_rates` — so this form neither edits nor writes it. The bound
// is fx.ts's plausibility band (identical to fx_rates() in the database), so a
// rate this form refuses to save is also a rate no screen will read.
const exchangeRateSchema = z.object({
  cny_per_usd: z
    .number()
    .positive("Enter how many CNY make 1 USD")
    .refine((v) => normalizeCnyPerUsd(v) !== null, "Must be between 2 and 20 CNY per 1 USD"),
});

type ExchangeRateData = z.infer<typeof exchangeRateSchema>;

const shippingMethods = [
  { id: "air", label: "Air Freight", baseRate: 8.5, unit: "per kg", estimatedDays: "5-7 days" },
  { id: "sea", label: "Sea Freight", baseRate: 2.5, unit: "per kg", estimatedDays: "25-35 days" },
  { id: "land", label: "Land Transport", baseRate: 4.0, unit: "per kg", estimatedDays: "10-15 days" },
];

export default function SettingsPage() {
  const perms = useAdminPermissions();
  const canManageMarkets = !perms.loading &&
    (perms.isSuperAdmin || (perms.configured && !perms.checksFailed && allowed(perms, "aiKeys")));
  const [requestedTab, setActiveTab] = useState<string>("General");
  // Honour a direct settings link only after permissions resolve.
  const activeTab = requestedTab === "Marketplaces" && !canManageMarkets ? "General" : requestedTab;
  const [isSaving, setIsSaving] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [saveMessage, setSaveMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // General settings
  const [storeName, setStoreName] = useState("ChinaSuuq");
  const [supportEmail, setSupportEmail] = useState("support@chinasuuq.com");
  const [whatsappNumber, setWhatsappNumber] = useState("+86 152 7707 4143");
  const [defaultLanguage, setDefaultLanguage] = useState("en");
  // The four keys above used to be hardcoded: the tab never read `settings`, so
  // it always showed (and then re-saved) the defaults over whatever was stored.
  const [isLoadingGeneral, setIsLoadingGeneral] = useState(true);
  const [generalError, setGeneralError] = useState<string | null>(null);

  // The one editable rate (CNY per 1 USD) plus the SOS row read for display.
  // Only `exchangeRates` is ever written back.
  const [exchangeRates, setExchangeRates] = useState<ExchangeRateData>({
    cny_per_usd: DEFAULT_CNY_PER_USD,
  });
  const [sosPerUsd, setSosPerUsd] = useState(DEFAULT_SOS_PER_USD);
  const [rateErrors, setRateErrors] = useState<Partial<Record<keyof ExchangeRateData, string>>>({});
  const [isLoadingRates, setIsLoadingRates] = useState(true);
  // False when no live CNY→USD row was read (unreachable table, or only an
  // implausible row) — the number on screen is a default, not the stored rate.
  const [rateFromLiveRow, setRateFromLiveRow] = useState(true);

  // Shipping settings
  const [methods, setMethods] = useState(shippingMethods);
  const [sampleWeight, setSampleWeight] = useState("12");
  const [isLoadingShipping, setIsLoadingShipping] = useState(true);
  const latestShipping = useRef(0);
  const [shippingError, setShippingError] = useState<string | null>(null);

  // Staff — there is no `staff` table: staff is staff_profiles joined to
  // profiles. profiles has no email column, so this list cannot show one.
  const [staffList, setStaffList] = useState<
    {
      id: string;
      user_id: string | null;
      role: string;
      department: string | null;
      profiles: { full_name: string | null } | null;
    }[]
  >([]);
  const [isLoadingStaff, setIsLoadingStaff] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);

  // AI Provider settings are managed by <AiSettingsTab /> (edge functions).

  // System Health
  const [health, setHealth] = useState<{
    latencyMs: number | null;
    sessionEmail: string | null;
    lastSignIn: string | null;
    counts: Record<string, number | "err">;
  }>({ latencyMs: null, sessionEmail: null, lastSignIn: null, counts: {} });
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const runHealthCheck = async () => {
    setIsCheckingHealth(true);
    const t0 = performance.now();
    try {
      const countsRes = await Promise.all(
        (
          [
            ["Orders", "admin_orders_view"],
            ["Products", "source_products"],
            ["Sourcing", "sourcing_requests"],
            ["Shipments", "shipments"],
            ["Payments", "payments"],
            ["Customers", "admin_customers_view"],
            ["Notifications", "notifications"],
            ["Marketplaces", "marketplaces"],
          ] as const
        ).map(async ([label, table]) => {
          const { count, error } = await supabase
            .from(table)
            .select("id", { count: "exact", head: true });
          return [label, error ? ("err" as const) : (count ?? 0)] as const;
        })
      );
      const session = await supabase.auth.getSession();
      setHealth({
        latencyMs: Math.round(performance.now() - t0),
        sessionEmail: session.data.session?.user?.email ?? null,
        lastSignIn: session.data.session?.user?.last_sign_in_at ?? null,
        counts: Object.fromEntries(countsRes),
      });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  useLoaderEffect(() => {
    if (activeTab === "System Health") return runHealthCheck();
  }, [activeTab]);

  const handlePasswordChange = async () => {
    if (newPassword.length < 8) {
      setSaveMessage({ type: "error", text: "Password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setSaveMessage({ type: "error", text: "Passwords do not match." });
      return;
    }
    setIsUpdatingPassword(true);
    setSaveMessage(null);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      setSaveMessage({ type: "success", text: "Admin password updated successfully." });
    } catch (err) {
      setSaveMessage({ type: "error", text: adminErrorMessage(err, "Password update failed. Please retry.") });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  useEffect(() => {
    if (saveMessage) feedback.current?.scrollIntoView({ block: "nearest" });
    if (saveMessage?.type !== "success") return;
    const timer = setTimeout(() => setSaveMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [saveMessage]);

  // Deep link from /admin/rates ("?tab=currency"). location.search is read on the
  // client instead of useSearchParams so the static prerender of this route does
  // not have to be wrapped in Suspense.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    const match = tabs.find((t) => t.toLowerCase() === (tab ?? "").toLowerCase());
    if (match) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one honour of ?tab= on mount
      setActiveTab(match);
    }
  }, []);

  const fetchExchangeRate = async () => {
    setIsLoadingRates(true);
    try {
      // fx.ts is the app's only rate reader: it already resolves the newest
      // active row per pair, flips an upside-down entry and rejects an
      // implausible one, so this form opens showing the number every other
      // admin screen is actually using.
      const fx = await getFxRates();
      setExchangeRates({ cny_per_usd: fx.cnyPerUsd });
      setSosPerUsd(fx.sosPerUsd);
      // A default/last-known number is fine to SHOW, never to present as the
      // stored rate: without this the tab displays 6.66 as if it were live and
      // the operator can save it back, overwriting a real row with a guess.
      setRateFromLiveRow(fx.fromLiveRow);
    } finally {
      setIsLoadingRates(false);
    }
  };

  const fetchGeneral = async () => {
    setIsLoadingGeneral(true);
    setGeneralError(null);
    try {
      const { data, error } = await supabase
        .from("settings")
        .select("key, value")
        .in("key", ["store_name", "support_email", "whatsapp_number", "default_language"]);
      if (error) {
        // Say so instead of rendering defaults as if they were the stored values.
        setGeneralError(adminErrorMessage(error, "Failed to load the general settings."));
        return;
      }
      for (const row of data || []) {
        const value = typeof row.value === "string" ? row.value : String(row.value ?? "");
        if (row.key === "store_name" && value) setStoreName(value);
        if (row.key === "support_email" && value) setSupportEmail(value);
        if (row.key === "whatsapp_number") setWhatsappNumber(value);
        if (row.key === "default_language" && value) setDefaultLanguage(value);
      }
    } catch (err) {
      setGeneralError(adminErrorMessage(err, "Failed to load the general settings."));
    } finally {
      setIsLoadingGeneral(false);
    }
  };

  const fetchStaff = async () => {
    setIsLoadingStaff(true);
    setStaffError(null);
    try {
      const { data, error } = await supabase
        .from("staff_profiles")
        .select("id, user_id, role, department, profiles(full_name)")
        .order("created_at", { ascending: false });

      if (error) {
        // Surface the failure instead of leaving a stale (or silently empty) list.
        setStaffError(error.message || "Failed to load staff members.");
        setStaffList([]);
      } else {
        // to-one embed: supabase-js types it as an array, runtime gives one object.
        setStaffList((data as unknown as typeof staffList) || []);
      }
    } catch (err) {
      setStaffError(adminErrorMessage(err, "Failed to load staff members."));
      setStaffList([]);
    } finally {
      setIsLoadingStaff(false);
    }
  };

  const handleSaveGeneral = async () => {
    /* Refuse to write until the stored values have actually been read.
     *
     * The four inputs are seeded with built-in defaults and only overwritten when
     * the `settings` read comes back. Allowing Save during that window (or after
     * the read failed) writes ChinaSuuq/support@chinasuuq.com/the default number
     * over whatever the operator had stored — an upsert cannot tell "unchanged"
     * from "not loaded yet". `generalError` already warns in that case; this stops
     * the click as well, because a warning above a live Save button is not a fix. */
    if (isLoadingGeneral) return;
    if (generalError) {
      setSaveMessage({
        type: "error",
        text: "Refusing to save: the stored settings could not be read, so saving would overwrite them with defaults.",
      });
      return;
    }
    if (!storeName.trim() || !z.string().email().safeParse(supportEmail.trim()).success) {
      setSaveMessage({ type: "error", text: "Enter a store name and a valid support email." });
      return;
    }
    setIsSaving(true);
    setSaveMessage(null);
    try {
      const settings = [
        { key: "store_name", value: storeName.trim() },
        { key: "support_email", value: supportEmail.trim() },
        { key: "whatsapp_number", value: whatsappNumber.trim() },
        { key: "default_language", value: defaultLanguage },
      ];

      // Independent settings keys — parallelised for speed. These are NOT atomic:
      // if one upsert fails the others may already have committed. Each key is
      // idempotent (upsert on `key`), so re-saving after an error converges safely.
      await Promise.all(
        settings.map(({ key, value }) =>
          supabase
            .from("settings")
            .upsert({ key, value }, { onConflict: "key" })
            .select("key")
            .then(({ data, error }) => {
              if (error) throw error;
              // An upsert that hits an existing row and is refused by RLS answers
              // 204/0 rows with no error, so the row must come back to count.
              if (!data || data.length === 0) {
                throw new Error(`"${key}" was not saved — your role cannot write settings.`);
              }
            })
        )
      );

      setSaveMessage({ type: "success", text: "General settings saved successfully" });
    } catch (err) {
      setSaveMessage({ type: "error", text: adminErrorMessage(err, "Failed to save") });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveCurrency = async () => {
    const result = exchangeRateSchema.safeParse(exchangeRates);
    if (!result.success) {
      const errors: Partial<Record<keyof ExchangeRateData, string>> = {};
      result.error.issues.forEach((issue) => {
        const field = issue.path[0] as keyof ExchangeRateData;
        errors[field] = issue.message;
      });
      setRateErrors(errors);
      return;
    }
    setRateErrors({});

    setIsSaving(true);
    setSaveMessage(null);
    try {
      // Writing the single live pair (CNY → USD) to exchange_rates. The insert
      // trigger retires the previous active row, so history accumulates on
      // /admin/rates while exactly one rate stays live. The SOS pair is not
      // touched here: it is a fixed checkout display constant, not a setting.
      const saved = await saveExchangeRate({
        from_currency: "CNY",
        to_currency: "USD",
        rate: result.data.cny_per_usd,
        reason: "Set in Admin → Settings",
        is_active: true,
        effective_from: new Date().toISOString(),
      });
      if (!saved.ok) throw new Error(saved.error || "Failed to save exchange rate");

      invalidateFx();
      setRateFromLiveRow(true);
      setSaveMessage({ type: "success", text: "Rate updated — every screen now uses it" });
    } catch (err) {
      setSaveMessage({ type: "error", text: adminErrorMessage(err, "Failed to save") });
    } finally {
      setIsSaving(false);
    }
  };

  // Shipping settings are persisted to the same `settings` KV table as the
  // General & Currency tabs (key "shipping_methods"), so a save survives a
  // reload instead of resetting to the defaults baked into the file.
  const fetchShipping = async () => {
    const request = ++latestShipping.current;
    setIsLoadingShipping(true);
    setShippingError(null);
    try {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "shipping_methods")
        .maybeSingle();
      if (request !== latestShipping.current) return;
      if (error) throw error;
      if (!data) {
        setMethods(shippingMethods);
        return;
      }
      const stored = typeof data.value === "string" ? JSON.parse(data.value) : data.value;
      const parsed = z.array(z.object({
        id: z.string(),
        baseRate: z.union([z.number(), z.string().trim().min(1)]).pipe(z.coerce.number().finite().nonnegative()),
        estimatedDays: z.string().trim().min(1),
      }).passthrough()).safeParse(stored);
      if (!parsed.success || parsed.data.some(row => !shippingMethods.some(method => method.id === row.id))) {
        throw new Error("Check the stored shipping methods before changing rates.");
      }
      setMethods(shippingMethods.map(method => {
        const saved = parsed.data.find(row => row.id === method.id);
        return saved ? { ...saved, ...method, baseRate: saved.baseRate, estimatedDays: saved.estimatedDays } : method;
      }));
    } catch (err) {
      if (request !== latestShipping.current) return;
      setShippingError(adminErrorMessage(err, "Could not load the stored shipping methods."));
    } finally {
      if (request === latestShipping.current) setIsLoadingShipping(false);
    }
  };

  /* Load the tab's data on first open, and again whenever the operator comes
   * back to that tab. Declared AFTER the three loaders so it never references a
   * `const` in its temporal dead zone — it only ran correctly before because
   * effects fire post-render, and any future call outside an effect would have
   * thrown ReferenceError. */
  useLoaderEffect(() => {
    if (activeTab === "General") return fetchGeneral();
    if (activeTab === "Currency") return fetchExchangeRate();
    if (activeTab === "Staff") return fetchStaff();
    if (activeTab === "Shipping") return fetchShipping();
  }, [activeTab]);

  const handleSaveShipping = async () => {
    if (isLoadingShipping || shippingError || isSaving) return;
    const invalid = methods.find(m => !Number.isFinite(m.baseRate) || m.baseRate < 0 || !m.estimatedDays.trim());
    if (invalid) {
      setSaveMessage({ type: "error", text: "Enter a non-negative rate and delivery estimate for " + invalid.label + "." });
      return;
    }
    setIsSaving(true);
    setSaveMessage(null);
    try {
      const { data: saved, error } = await supabase
        .from("settings")
        .upsert(
          { key: "shipping_methods", value: JSON.stringify(methods) },
          { onConflict: "key" }
        )
        .select("key");
      if (error) throw error;
      if (!saved || saved.length === 0) {
        throw new Error("Shipping methods were not saved — your role cannot write settings.");
      }
      setSaveMessage({ type: "success", text: "Shipping methods saved for staff" });
    } catch (err) {
      setSaveMessage({ type: "error", text: adminErrorMessage(err, "Failed to save") });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRefreshRate = async () => {
    setIsLoadingRates(true);
    try {
      // Keyless, quoted from USD, so rates.CNY is CNY-per-USD — the same
      // direction exchange_rates stores. This fills the ONE box; the shilling
      // figure is a fixed checkout constant and is deliberately not fetched
      // (the market rate and the app's 530 are different numbers on purpose).
      const res = await fetch("https://api.exchangerate-api.com/v4/latest/USD");
      if (!res.ok) throw new Error(`Rate API returned ${res.status}`);
      const data = await res.json();

      if (data?.base !== "USD") throw new Error("Rate source did not return a USD quote.");
      const cnyPerUsd = normalizeCnyPerUsd(Number(data?.rates?.CNY));
      if (cnyPerUsd === null) {
        throw new Error("Live rate failed the plausibility check — nothing was loaded");
      }

      setExchangeRates({ cny_per_usd: Math.round(cnyPerUsd * 10000) / 10000 });
      setRateErrors({});
      setSaveMessage({ type: "success", text: "Live rate loaded — Save Rate to apply it" });
    } catch (err) {
      setSaveMessage({
        type: "error",
        text: adminErrorMessage(err, "Failed to fetch live rates"),
      });
    } finally {
      setIsLoadingRates(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Platform configuration and preferences" />

      {/* Tabs */}
      <div className="admin-segment flex-wrap" role="group" aria-label="Settings sections">
        {tabs.filter((tab) => tab !== "Marketplaces" || canManageMarkets).map((tab) => (
          <button
            key={tab}
            aria-pressed={activeTab === tab}
            onClick={() => {
              if (tab === activeTab) return;
              setActiveTab(tab);
              setSaveMessage(null);
              const url = new URL(window.location.href);
              if (tab === "General") url.searchParams.delete("tab");
              else url.searchParams.set("tab", tab.toLowerCase());
              window.history.replaceState(null, "", url);
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Save message */}
      {saveMessage && (
        <div ref={feedback} role={saveMessage.type === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium",
            saveMessage.type === "success"
              ? "border-success/20 bg-success/5 text-success"
              : "border-error/20 bg-error/5 text-error"
          )}
        >
          {saveMessage.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{saveMessage.text}</span>
        </div>
      )}

      {/* General Settings */}
      {activeTab === "General" && (
        <SectionCard
          title="General Settings"
          subtitle="Store details for staff. Saving here does not change the name, support contacts or language in the Android app."
          bodyClassName="space-y-6"
        >
          {generalError && (
            <div className="flex items-start gap-2 rounded-xl border border-error/25 bg-error/5 px-4 py-3 text-sm text-dark-900/70">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" />
              <span>{generalError} Reload settings before saving.</span>
              <button className="admin-btn-outline shrink-0" onClick={fetchGeneral}>Retry</button>
            </div>
          )}
          <fieldset disabled={isLoadingGeneral || !!generalError || isSaving} className="grid min-w-0 gap-x-5 gap-y-1 sm:grid-cols-2">
            <Field label="Store Name">
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="admin-input"
              />
            </Field>
            <Field label="Support Email">
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="admin-input"
              />
            </Field>
            <Field label="WhatsApp Number">
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="admin-input"
              />
            </Field>
            <Field label="Default Language">
              <select
                value={defaultLanguage}
                onChange={(e) => setDefaultLanguage(e.target.value)}
                className="admin-input"
              >
                <option value="en">English</option>
                <option value="so">Somali</option>
                <option value="zh">Chinese</option>
              </select>
            </Field>
          </fieldset>

          <div className="flex justify-end border-t border-dark-900/[0.06] pt-4">
            <button
              onClick={handleSaveGeneral}
              disabled={isSaving || isLoadingGeneral || !!generalError}
              title={
                generalError
                  ? "The stored settings could not be read — fix that first or a save would overwrite them with defaults"
                  : isLoadingGeneral
                    ? "Reading the stored settings…"
                    : undefined
              }
              className="admin-btn-primary"
            >
              {isSaving || isLoadingGeneral ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {isLoadingGeneral ? "Loading…" : "Save Changes"}
            </button>
          </div>
        </SectionCard>
      )}

      {/* Currency Settings */}
      {activeTab === "Currency" && (
        <SectionCard
          title="Exchange Rate"
          subtitle="One number controls every price in the admin and the app"
          bodyClassName="space-y-6"
          actions={
            <button
              onClick={handleRefreshRate}
              disabled={isLoadingRates || isSaving}
              className="admin-btn-outline h-9"
            >
              <RefreshCw className={cn("h-4 w-4", isLoadingRates && "animate-spin")} />
              Fetch Live Rate
            </button>
          }
        >
          {!rateFromLiveRow && (
            <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-dark-900/70">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>
                The live CNY→USD rate could not be read, so the number below is the last known
                or offline default — not what the app is pricing with. Verify before saving.
              </span>
            </div>
          )}
          <div className="max-w-sm">
            <Field
              label="CNY per 1 USD — how many ¥ make $1"
              hint={`USD = CNY ÷ ${exchangeRates.cny_per_usd || "—"} · 1 CNY = $${
                exchangeRates.cny_per_usd > 0 ? (1 / exchangeRates.cny_per_usd).toFixed(4) : "—"
              }`}
            >
              <input
                type="number"
                step="0.0001"
                disabled={isLoadingRates || isSaving}
                aria-label="CNY per 1 USD — how many ¥ make $1"
                aria-invalid={!!rateErrors.cny_per_usd}
                value={exchangeRates.cny_per_usd}
                onChange={(e) => setExchangeRates((prev) => ({ ...prev, cny_per_usd: parseFloat(e.target.value) || 0 }))}
                className={cn(
                  "admin-input",
                  rateErrors.cny_per_usd && "border-error/60 focus:border-error/60 focus:ring-error/15"
                )}
              />
              {rateErrors.cny_per_usd && (
                <p className="mt-1 text-xs font-medium text-error">{rateErrors.cny_per_usd}</p>
              )}
            </Field>
          </div>

          {/* Derived from whatever is in the box, so an entry that reads wrong to
              the eye ($0.15 per dollar typed as 0.15) is obvious before it is
              saved — the database trigger would flip it, and better that the
              owner sees it here first. */}
          <div className="rounded-xl border border-brand-500/20 bg-brand-50/60 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-dark-900/45">
              What this number does in the app
            </p>
            <p className="mt-1 text-sm font-bold tabular-nums text-dark-900">
              {derivedReadout(exchangeRates.cny_per_usd, sosPerUsd)}
            </p>
            <p className="mt-2 text-xs text-dark-900/55">
              Checkout uses a separate fixed rate of {sosPerUsd} SOS per $1.
            </p>
          </div>

          <div className="rounded-xl border border-warning/20 bg-warning/5 p-4">
            <p className="text-sm text-dark-900/60">
              Check the conversion before saving. This rate applies to sourcing, quotes, orders,
              the customer app and the AI price reader.
            </p>
          </div>

          <div className="flex justify-end border-t border-dark-900/[0.06] pt-4">
            <button
              onClick={handleSaveCurrency}
              disabled={isSaving || isLoadingRates}
              className="admin-btn-primary"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Rate
            </button>
          </div>
        </SectionCard>
      )}

      {/* Shipping Settings */}
      {activeTab === "Shipping" && (
        <SectionCard
          title="Shipping Methods"
          subtitle="Save reference rates for staff and compare them with Android checkout estimates."
          bodyClassName="space-y-4"
        >
          {shippingError && (
            <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-dark-900/70">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <span>{shippingError} Reload rates before saving.</span>
              <button className="admin-btn-outline shrink-0" onClick={fetchShipping}>Retry</button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--admin-surface-2)] p-4">
            <div className="min-w-0 flex-1 basis-56">
              <p className="flex items-center gap-2 text-sm font-semibold text-[var(--admin-text)]">
                <Smartphone aria-hidden className="h-4 w-4 text-[var(--action)]" />
                Android checkout · Build {androidDownload.build}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--admin-text-muted)]">
                {checkoutFreight("air")
                  ? "Test one cart line using its total weight. Customers pay freight on arrival in Somalia."
                  : "Checkout estimates for this build have not been verified."}
              </p>
            </div>
            {checkoutFreight("air") && (
              <div className="w-full sm:w-40">
                <label htmlFor="sample-weight" className="admin-label">Sample weight (kg)</label>
                <input id="sample-weight" className="admin-input h-9 text-right tabular-nums"
                  type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="Enter kg"
                  value={sampleWeight} onChange={event => setSampleWeight(event.target.value)} />
              </div>
            )}
          </div>
          {methods.map((method) => {
            const terms = checkoutFreight(method.id);
            const estimate = terms ? estimateLine(terms, Number(sampleWeight)) : null;
            const Icon = method.id === "air" ? Plane : method.id === "sea" ? Ship : Truck;
            return (
              <div
                key={method.id}
                className="grid min-w-0 items-center gap-4 rounded-xl border border-[var(--admin-border)] p-4 sm:grid-cols-2 xl:grid-cols-[1fr_1.6fr_2fr]"
              >
                <div className="flex items-center gap-3 sm:col-span-2 xl:col-span-1">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-[var(--action)]">
                    <Icon aria-hidden className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-[var(--admin-text)]">{method.label}</p>
                </div>
                <div className="min-w-0 text-xs leading-relaxed text-[var(--admin-text-muted)]">
                  {terms ? (
                    <>
                      <p className="font-semibold tabular-nums text-[var(--admin-text)]" aria-live="polite">
                        Android estimate {estimate === null ? "—" : `$${estimate.toFixed(2)}`}
                      </p>
                      <p>${terms.rate.toFixed(2)}/kg · ${terms.minimum} minimum · {terms.days} days</p>
                    </>
                  ) : terms === null ? "Unavailable at Android checkout" : "Estimate unavailable"}
                </div>
                <fieldset disabled={isSaving || isLoadingShipping || !!shippingError} className="grid min-w-0 grid-cols-2 gap-3">
                  <legend className="sr-only">{method.label} staff reference</legend>
                  <div className="min-w-0">
                    <label htmlFor={`shipping-rate-${method.id}`} className="admin-label">Staff rate ($/kg)</label>
                    <input id={`shipping-rate-${method.id}`}
                      type="number"
                      min="0"
                      step="0.01"
                      value={Number.isFinite(method.baseRate) ? method.baseRate : ""}
                      onChange={(e) => {
                        setMethods((prev) =>
                          prev.map((m) =>
                            m.id === method.id ? { ...m, baseRate: e.target.valueAsNumber } : m
                          )
                        );
                      }}
                      className="admin-input h-9 px-3 text-right"
                    />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`shipping-days-${method.id}`} className="admin-label">Staff estimate</label>
                    <input id={`shipping-days-${method.id}`}
                      type="text"
                      value={method.estimatedDays}
                      onChange={(e) => {
                        setMethods((prev) =>
                          prev.map((m) =>
                            m.id === method.id ? { ...m, estimatedDays: e.target.value } : m
                          )
                        );
                      }}
                      className="admin-input h-9 px-3 text-right"
                    />
                  </div>
                </fieldset>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dark-900/[0.06] pt-4">
            <p className="text-xs leading-relaxed text-dark-900/60">
              Saving these rates updates the staff reference only. Android checkout estimates stay the same.
            </p>
            <button
              onClick={handleSaveShipping}
              disabled={isSaving || isLoadingShipping || !!shippingError}
              className="admin-btn-primary h-9 shrink-0"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Rates
            </button>
          </div>
        </SectionCard>
      )}

      {/* Staff Settings */}
      {activeTab === "Staff" && (
        <SectionCard
          title="Staff Members"
          actions={<Link href="/admin/staff/" className="admin-btn-outline">Manage staff</Link>}
          subtitle="Team members with dashboard access"
          bodyClassName="space-y-4"
        >
          {isLoadingStaff ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton h-12 w-full" />
              ))}
            </div>
          ) : staffError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-8 text-center">
              <p className="text-sm font-medium text-rose-600">Couldn&apos;t load staff members.</p>
              <p className="mt-1 text-xs text-rose-500/80">{staffError}</p>
              <button onClick={fetchStaff} className="admin-btn-outline mt-3 h-9">
                Retry
              </button>
            </div>
          ) : staffList.length === 0 ? (
            <div className="rounded-xl bg-dark-50 p-8 text-center">
              <p className="text-sm text-dark-900/45">
                No staff members yet. Open Manage staff to invite a teammate.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-dark-900/[0.06]">
              <table data-mobile-rows className="admin-table w-full">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Department</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {staffList.map((staff) => (
                    <tr key={staff.id}>
                      <td data-label="Name" className="font-medium">{staff.profiles?.full_name || "—"}</td>
                      <td data-label="Department" className="text-dark-900/60">{staff.department || "—"}</td>
                      <td data-label="Role">
                        <span className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-600 capitalize">
                          {staff.role.replace(/_/g, " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-dark-900/40">
                Sign-in emails are not stored on profiles, so they cannot be listed here.
              </p>
            </div>
          )}
        </SectionCard>
      )}

      {/* System Health */}
      {activeTab === "System Health" && (
        <>
          <SectionCard
            title="System Health"
            subtitle="Live database diagnostics and session status"
            bodyClassName="space-y-5"
            actions={
              <button
                onClick={runHealthCheck}
                disabled={isCheckingHealth}
                className="admin-btn-outline h-8 px-3 text-xs"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", isCheckingHealth && "animate-spin")} />
                Re-run check
              </button>
            }
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-dark-900/[0.06] bg-warm-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-dark-900/40">DB Latency</p>
                <p className="mt-1 text-xl font-bold text-dark-900">
                  {health.latencyMs === null ? "—" : `${health.latencyMs} ms`}
                </p>
                <p className="mt-0.5 text-[11px] text-dark-900/40">
                  {health.latencyMs !== null && health.latencyMs < 800 ? "Healthy" : health.latencyMs !== null ? "Slow — check network" : "Run a check"}
                </p>
              </div>
              <div className="rounded-2xl border border-dark-900/[0.06] bg-warm-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-dark-900/40">Signed in as</p>
                <p className="mt-1 truncate text-sm font-bold text-dark-900">{health.sessionEmail ?? "—"}</p>
                <p className="mt-0.5 text-[11px] text-dark-900/40">
                  {health.lastSignIn ? `Last sign-in ${new Date(health.lastSignIn).toLocaleString()}` : ""}
                </p>
              </div>
              <div className="rounded-2xl border border-dark-900/[0.06] bg-warm-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-dark-900/40">Connection</p>
                <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-success">
                  <CheckCircle2 className="h-4 w-4" />
                  Supabase reachable
                </p>
                <p className="mt-0.5 text-[11px] text-dark-900/40">8 tables head-counted</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-dark-900/[0.06]">
              <table data-mobile-rows className="admin-table w-full">
                <thead>
                  <tr>
                    <th>Table</th>
                    <th>Rows</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-dark-900/[0.04]">
                  {Object.entries(health.counts).length === 0 ? (
                    <tr>
                      <td colSpan={2} className="text-center text-sm text-dark-900/40">
                        {isCheckingHealth ? "Counting rows…" : "No data — run a check."}
                      </td>
                    </tr>
                  ) : (
                    Object.entries(health.counts).map(([label, count]) => (
                      <tr key={label}>
                        <td data-label="Table" className="font-medium text-dark-900">{label}</td>
                        <td data-label="Rows" className={cn("font-bold", count === "err" ? "text-error" : "text-dark-900")}>
                          {count === "err" ? "unavailable" : (count as number).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard
            title="Security — Admin Password"
            subtitle="Change the password for your admin account (Supabase Auth)"
            bodyClassName="space-y-5"
          >
            <div className="grid gap-x-5 gap-y-1 sm:grid-cols-2">
              <Field label="New Password">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="admin-input"
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirm New Password">
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat the new password"
                  className="admin-input"
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <button
                onClick={handlePasswordChange}
                disabled={isUpdatingPassword || !newPassword || !confirmPassword}
                className="admin-btn-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isUpdatingPassword ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Update password
              </button>
            </div>
          </SectionCard>
        </>
      )}

      {/* AI Provider Settings */}
      {activeTab === "AI Provider" && <AiSettingsTab />}
      {canManageMarkets && activeTab === "Marketplaces" && <MarketSettingsTab />}
    </div>
  );
}
