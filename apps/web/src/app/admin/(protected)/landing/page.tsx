"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, ChevronDown, CircleAlert, ExternalLink, Globe2, History, Loader2, Monitor, RefreshCw, RotateCcw, Smartphone, Upload } from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { PageHeader } from "@/components/admin/ui";
import { MarketIcon, unifiedMarkets } from "@/components/admin/UnifiedMarkets";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { supabase } from "@/lib/supabase";
import { defaultLanding, heroSources, landingSchema, maxLengths, type LandingContent } from "@/lib/landingContent";
import { fetchEdition, mayPublish, originalEdition, publishEdition, readLocal, saveLocal, type Edition } from "@/lib/admin/landingStudio";
import "./studio.css";

type Language = "en" | "so";
type CopyKey = keyof LandingContent[Language];
type Action = LandingContent["action"];
const fields: Record<CopyKey, string> = {
  headline: "Headline", accent: "Orange line", body: "Description", cta: "Button label",
  businessTitle: "Business headline", businessBody: "Business description",
};
const actions = {
  quote: { label: "Quote request", en: defaultLanding.en.cta, so: defaultLanding.so.cta },
  download: { label: "Get the app", en: "Get the app", so: "Soo dejiso abka" },
  whatsapp: { label: "WhatsApp", en: "Chat on WhatsApp", so: "Nagala hadal WhatsApp" },
};
const options = [
  ["showBusiness", "Business section", "Show the shop owner’s story."],
  ["showHelp", "Help section", "Show common questions and answers."],
  ["motion", "Motion graphics", "Visitors can still choose reduced motion."],
] as const;

function dateText(stamp: string | null) {
  return stamp ? new Date(stamp).toLocaleString("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Original design";
}

function Composition({ copy, lang }: { copy: LandingContent; lang: Language }) {
  const [phone, setPhone] = useState(false);
  const arranged = [...unifiedMarkets].sort((a, b) => Number(b.id === copy.featuredMarket) - Number(a.id === copy.featuredMarket));
  const words = copy[lang];
  return (
    <section aria-label="Layout preview" className="ls-preview admin-card">
      <header className="ls-row">
        <strong>Layout preview</strong>
        <div className="admin-segment" role="group" aria-label="Preview size">
          <button onClick={() => setPhone(false)} aria-pressed={!phone} aria-label="Desktop preview"><Monitor size={17}/></button>
          <button onClick={() => setPhone(true)} aria-pressed={phone} aria-label="Phone preview"><Smartphone size={17}/></button>
        </div>
      </header>
      <div className="ls-stage">
        <div className="ls-layout" lang={lang} data-phone={phone}>
          <div className="ls-mini">
            <div className="ls-mini-nav">
              <img src="/icons/chinasuuq-192.png" width="26" alt="" />
              <b>China<span>Suuq</span></b>
              <span><Globe2 size={12}/>{lang.toUpperCase()}</span>
            </div>
            <div className="ls-mini-header">
              <div>
                <strong>{words.headline} <span>{words.accent}</span></strong>
                <p>{words.body}</p>
                <span>{words.cta} <ArrowUpRight size={12}/></span>
              </div>
              <div className="ls-mini-image" data-hero={copy.hero} data-motion={copy.motion}>
                <img alt="" src={heroSources[copy.hero]}/>
                <img alt="" src="/images/storefront/plane.webp" className="ls-mini-plane"/>
              </div>
            </div>
            <div className="ls-mini-markets">
              {arranged.map(m => <span key={m.id} data-featured={copy.featuredMarket === m.id}>{m.name}</span>)}
            </div>
            {copy.showBusiness && <div className="ls-mini-story">
              <img src="/images/market/shop.webp" alt=""/>
              <div><strong>{words.businessTitle}</strong><p>{words.businessBody}</p></div>
            </div>}
            {copy.showHelp && <div className="ls-mini-help">{lang === "en" ? "Help" : "Caawimaad"} <ChevronDown size={14}/></div>}
          </div>
        </div>
      </div>
      <p>Open the full preview to check the exact layout, animations and links.</p>
    </section>
  );
}

export default function LandingStudio() {
  const permissions = useAdminPermissions();
  const [lang, setLang] = useState<Language>("en");
  const [expanded, setExpanded] = useState(false);
  const [uid, setUid] = useState("");
  const [live, setLive] = useState<Edition>(originalEdition);
  const [draft, setDraft] = useState<LandingContent>(defaultLanding);
  const [previous, setPrevious] = useState<Edition | null>(null);
  const [recovered, setRecovered] = useState<Edition | null>(null);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [readError, setReadError] = useState("");
  const [notice, setNotice] = useState("");
  const [previewError, setPreviewError] = useState(false);
  const [failure, setFailure] = useState("");
  const [local, setLocal] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const saving = useRef(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(live.content);
  const valid = landingSchema.safeParse(draft);
  const canEdit = mayPublish(permissions) && Boolean(uid);
  const canPublish = canEdit && !readError && !failure && !busy && !publishing && dirty && valid.success;

  useLoaderEffect(async ({cancelled}) => {
    setBusy(true);
    setNotice("");
    setFailure("");
    setPreviewError(false);
    const { data } = await supabase.auth.getSession();
    if (cancelled()) return;
    const id = data.session?.user?.id || "";
    setUid(id);
    setPrevious(readLocal(id, "previous"));
    const saved = readLocal(id, "draft");
    try {
      const page = await fetchEdition();
      if (cancelled()) return;
      setLive(page);
      setReadError("");
      setDraft(page.content);
      setLocal(false);
      setRecovered(saved && JSON.stringify(page.content) !== JSON.stringify(saved.content) ? saved : null);
    } catch (err) {
      if (cancelled()) return;
      setReadError(err instanceof Error ? err.message : "The website could not be loaded.");
      setRecovered(saved);
    } finally {
      if (!cancelled()) setBusy(false);
    }
  }, [reload]);

  function update(next: LandingContent) {
    if (!canEdit || publishing) return;
    setDraft(next);
    setPreviewError(false);
    setNotice("");
    setRecovered(null);
    const matches = JSON.stringify(next) === JSON.stringify(live.content);
    const check = landingSchema.safeParse(next);
    setLocal(check.success && saveLocal(uid, "draft", matches ? null : { content: check.data, timestamp: live.timestamp }));
  }

  function changeAction(action: Action) {
    const apply = (language: Language) => {
      const words = draft[language];
      return words.cta === actions[draft.action][language] ? { ...words, cta: actions[action][language] } : words;
    };
    update({ ...draft, action, en: apply("en"), so: apply("so") });
  }

  function preview() {
    if (!valid.success) return;
    try {
      // Open synchronously so the new tab inherits an isolated copy of this session.
      sessionStorage.setItem("cs-landing-preview", JSON.stringify(valid.data));
      const tab = window.open("/?studio=preview&lang=" + lang, "_blank");
      if (!tab) throw new Error();
      tab.opener = null;
      setPreviewError(false);
    } catch {
      setPreviewError(true);
    } finally {
      try { sessionStorage.removeItem("cs-landing-preview"); } catch { /* Storage blocked. */ }
    }
  }

  async function publish() {
    if (!canPublish || saving.current) return;
    saving.current = true;
    setPublishing(true);
    try {
      const next = await publishEdition(uid, live, draft);
      const saved = saveLocal(uid, "previous", live);
      saveLocal(uid, "draft", null);
      setPrevious(live);
      setLive(next);
      setDraft(next.content);
      setRecovered(null);
      setNotice("Both languages published." + (saved ? "" : " The previous version is available until you leave this page."));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Publication couldn’t be confirmed. Reload the published page to check it.");
      setNotice("");
    } finally {
      setPublishing(false);
      setConfirm(false);
      saving.current = false;
    }
  }

  function copyField(key: CopyKey) {
    const value = draft[lang][key];
    const long = key === "body" || key === "businessBody";
    const props = {
      lang, value, maxLength: maxLengths[key], required: true, "aria-label": fields[key],
      "aria-invalid": !value.trim(), className: "admin-input",
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        update({ ...draft, [lang]: { ...draft[lang], [key]: e.currentTarget.value } }),
    };
    return <label key={key} className="ls-field">
      <span>{fields[key]}<small>{value.length} / {maxLengths[key]}</small></span>
      {long ? <textarea {...props} rows={4}/> : <input {...props} />}
    </label>;
  }

  if (busy || permissions.loading) return (
    <div><PageHeader title="Website studio"/><p className="ls-message" role="status">
      <Loader2 className="animate-spin" size={18}/> Checking the current version…
    </p></div>
  );

  const stamp = readError ? "Local preview only" : live.timestamp ? "Published " + dateText(live.timestamp) : "Original design";
  const validation = !valid.success ? valid.error.issues[0]?.path : null;
  return (
    <div className="ls-root space-y-5">
      <PageHeader title="Website studio" subtitle={"Landing page · " + stamp}
        meta={validation ? <small className="ls-warning" role="alert">Complete {String(validation[0]).toUpperCase()} · {fields[validation[1] as CopyKey] || "required fields"}</small>
          : dirty && <small className="ls-draft">{local ? "Draft saved on this device" : "Draft only in this tab"}</small>}
        actions={<>
          <Link className="admin-btn-outline" href="/admin/mobile/"><Smartphone size={16}/>Mobile home banners</Link>
          <button type="button" className="admin-btn-outline" onClick={preview} disabled={!valid.success}><ExternalLink size={16}/>Full preview</button>
          {canEdit && <button type="button" className="admin-btn-primary" disabled={!canPublish} onClick={() => setConfirm(true)}>
            <Upload size={16}/>Publish changes
          </button>}
        </>} />
      {!canEdit && <div className="ls-message" role="status">
        <CircleAlert size={17}/> {permissions.checksFailed || !uid ? "Publishing access could not be verified." : "Read only. A website administrator can publish changes."}
        <button onClick={permissions.reload}>Check access</button>
      </div>}
      {(readError || failure) && <div className="ls-message" role="alert">
        <CircleAlert size={17}/>{failure || readError}
        <button onClick={() => setReload(n => n+1)}><RefreshCw size={14}/>Reload published page</button>
      </div>}
      {previewError && <div role="alert" className="ls-message"><CircleAlert size={16}/>Allow pop-ups and browser storage to open a full preview.</div>}
      {notice && <div role="status" className="ls-message" data-notice><Check size={16}/>{notice}</div>}
      {recovered && canEdit && <div role="status" className="ls-message">
        <History size={17}/>{recovered.timestamp === live.timestamp ? "A draft is saved on this device." : "A draft saved on this device was based on a different version. Check both languages before publishing."}
        <button onClick={() => update(recovered.content)}>Resume draft</button>
        <button onClick={() => { saveLocal(uid, "draft", null); setRecovered(null); }}>Discard draft</button>
      </div>}
      <div className="ls-workspace">
        <div className="ls-editor">
          <section className="admin-card">
            <header className="ls-row">
              <h2>Page copy</h2>
              <div className="admin-segment" role="group" aria-label="Editing language">
                <button aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
                <button aria-pressed={lang === "so"} onClick={() => setLang("so")}>Soomaali</button>
              </div>
            </header>
            <fieldset disabled={!canEdit || publishing} className="ls-stack">
              <div className="ls-inline">{copyField("headline")}{copyField("accent")}</div>
              {copyField("body")}
              <div className="ls-inline">
                <label className="ls-field">
                  <span>Button destination</span>
                  <select className="admin-input" value={draft.action} onChange={e => changeAction(e.target.value as Action)}>
                    {Object.entries(actions).map(([value, item]) => <option value={value} key={value}>{item.label}</option>)}
                  </select>
                </label>
                {copyField("cta")}
              </div>
              <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
                <summary>Business copy<ChevronDown size={17}/></summary>
                {copyField("businessTitle")}{copyField("businessBody")}
              </details>
            </fieldset>
          </section>

          <fieldset className="admin-card ls-stack" disabled={!canEdit || publishing}>
            <h2>Artwork &amp; layout</h2>
            <div role="group" aria-label="Campaign artwork" className="ls-images">
              {(["shopper", "classic"] as const).map(key => <button key={key} data-hero={key} aria-pressed={draft.hero === key}
                onClick={() => update({ ...draft, hero: key })}>
                <img src={heroSources[key]} alt=""/>
                {key === "shopper" ? "Market" : "Classic"} {draft.hero === key && <Check size={15}/>}
              </button>)}
            </div>
            <h3>Featured marketplace</h3>
            <div className="ls-sources" role="group" aria-label="Featured marketplace">
              {unifiedMarkets.map(m => <button key={m.id} aria-pressed={m.id === draft.featuredMarket}
                onClick={() => update({ ...draft, featuredMarket: m.id })}>
                <MarketIcon size={23} market={m.id}/>{m.name}
              </button>)}
            </div>
            <div className="ls-options">{options.map(([key, label, info]) =>
              <label key={key}>
                <span><strong>{label}</strong><small>{info}</small></span>
                <input type="checkbox" role="switch" aria-label={label} checked={draft[key]}
                  onChange={e => update({ ...draft, [key]: e.currentTarget.checked })}/>
              </label>
            )}</div>
          </fieldset>
        </div>
        <div className="ls-aside">
          <Composition copy={draft} lang={lang} />
          <section className="admin-card ls-history">
            <h2>Versions</h2>
            <div role="status">
              {validation ? "Fix missing fields to save a draft"
                : dirty ? (local ? "Draft saved on this device" : "Draft only in this tab") : readError ? "Published version unavailable" : "No pending changes"}
            </div>
            {canEdit && <>
              <div className="ls-row">
                <button disabled={!dirty || publishing} onClick={() => update(live.content)}><RotateCcw size={15}/>Undo edits</button>
                <button disabled={publishing} onClick={() => update(defaultLanding)}>Load original design</button>
              </div>
              {previous && <div className="ls-row">
                <small>{dateText(previous.timestamp)} · This device</small>
                <button disabled={publishing} onClick={() => update(previous.content)}><History size={15}/>Restore to draft</button>
              </div>}
            </>}
          </section>
        </div>
      </div>
      <ConfirmDialog open={confirm} title="Publish both languages?" danger={false}
        message="Visitors will see these changes on the website. The previous version will be kept on this device."
        confirmText="Publish website" onConfirm={publish} onCancel={() => setConfirm(false)} loading={publishing}/>
    </div>
  );
}
