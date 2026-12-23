"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Camera, Check, ChevronRight, Clock3, Copy, ImagePlus, MapPin, Plane, Plus, RefreshCw, RotateCcw, Search, Send, Smartphone, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { PageHeader } from "@/components/admin/ui";
import { MarketIcon, unifiedMarkets } from "@/components/admin/UnifiedMarkets";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { androidDownload } from "@/lib/androidDownload";
import { supabase } from "@/lib/supabase";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { mayPublish } from "@/lib/admin/landingStudio";
import { bannerText, defaultHome, mobileHomeSchema, type Banner, type MobileHome } from "@/lib/admin/mobileContent";
import { original, publishHome, readHome, recall, remember, uploadPhoto, type Publication } from "@/lib/admin/mobileStudio";
import "./mobile-home.css";

const destinations = {
  search: "Search", markets: "All markets", photo: "Find by photo", categories: "Categories",
  basket: "Basket", "1688": "1688", alibaba: "Alibaba.com", yiwugo: "YiwuGo", chinagoods: "ChinaGoods",
};
const labels = { line1: "First line", line2: "Second line", cta: "Button label" };
const artwork = { shopper: "Shopper", recipient: "Delivery", friends: "Friends" };
const builtIn = (art: Banner["art"]) => "/images/unified/" + art + ".webp";
const picture = (slide: Banner) => slide.image || builtIn(slide.art);
const fieldTime = (iso: string | null) => iso ? new Date(Date.parse(iso) + 10800000).toISOString().slice(0,16) : "";
const dbTime = (eat: string) => eat ? new Date(eat + ":00+03:00").toISOString() : null;
function state(slide: Banner, now: number) {
  if (!slide.enabled) return "Hidden";
  if (slide.endsAt && Date.parse(slide.endsAt) <= now) return "Ended";
  if (slide.startsAt && Date.parse(slide.startsAt) > now) return "Scheduled";
  return "Active";
}
const message = (error: unknown) => error instanceof Error ? error.message : "Check your connection and try again.";
const same = (a: MobileHome, b: MobileHome) => JSON.stringify(a) === JSON.stringify(b);

function Preview({ slide, lang, slides, select }: {
  slide: Banner; lang: "en" | "so"; slides: Banner[]; select: (id: string) => void;
}) {
  const [city, setCity] = useState("Hargeisa");
  const [first, second, cta] = bannerText(slide,lang === "so",city);
  const size = Math.min(7.6, 41 / Math.max(4.55, Math.max(first.length,second.length) * .51));
  return <section className="admin-card mh-preview" aria-label="App preview">
    <div className="mh-row">
      <h2><Smartphone size={17}/> App preview</h2>
      <label><MapPin size={14}/><select aria-label="Preview city" value={city} onChange={e => setCity(e.target.value)}>
        {["Hargeisa","Mogadishu","Borama","Berbera","Burao","Bosaso"].map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div>
    <div className="mh-phone" lang={lang}>
      <div className="mh-search"><Search size={15}/>{lang === "so" ? "Raadi ama geli link" : "Search or paste a link"}<span><Camera size={15}/></span></div>
      <div className="mh-campaign" data-tone={slide.tone} key={slide.id}>
        <svg viewBox="0 0 500 250" fill="none" aria-hidden="true">
          <circle cx="380" cy="152" r="138" stroke="#fff5cb" opacity=".26" strokeWidth="18"/>
          <path d="M-28 235C135 186 188 328 340 159S522 -12 556 19" stroke="#ffd56b" opacity=".27" strokeWidth="53"/>
          <path d="M-4 265C172 271 392 82 514 8" stroke="#fff1b5" opacity=".18" strokeWidth="30"/>
          <path d="M42 264C80 204 146 228 228 175" stroke="#fff8dd" strokeWidth="1.5" strokeDasharray="2 5"/>
        </svg>
        <Plane className="mh-plane" size={15}/>
        <img alt="" src={picture(slide)} data-custom={!!slide.image} data-art={slide.art}/>
        <div className="mh-words">
          <strong style={{ fontSize: size+"cqi" }}>{first || "…"}<br/>{second || "…"}</strong>
          <span style={{ fontSize: Math.min(3.45,54/Math.max(cta.length,1))+"cqi" }}>{cta || "…"}<ArrowRight size={13}/></span>
        </div>
        <div className="mh-dots">{slides.map((item,i) => <button key={item.id} aria-label={"Preview banner "+(i+1)}
          aria-pressed={slide.id === item.id} onClick={() => select(item.id)} />)}</div>
      </div>
      <div className="mh-markets">{unifiedMarkets.map(m => <div key={m.id}><MarketIcon market={m.id} size={28}/>{m.name}</div>)}</div>
    </div>
    <div className="mh-row mh-target">Opens <b>{destinations[slide.action]}</b></div>
  </section>;
}

export default function MobileHomeStudio() {
  const permissions = useAdminPermissions();
  const [uid,setUid] = useState("");
  const [current,setCurrent] = useState(original);
  const [home,setHome] = useState(defaultHome);
  const [selected,setSelected] = useState(defaultHome.slides[0].id);
  const [lang,setLang] = useState<"en"|"so">("en");
  const [notice,setNotice] = useState("");
  const [failure,setFailure] = useState("");
  const [error,setError] = useState("");
  const [reload,setReload] = useState(0);
  const [saved,setSaved] = useState<Publication | null>(null);
  const [previous,setPrevious] = useState<Publication | null>(null);
  const [local,setLocal] = useState(false);
  const [now,setNow] = useState(Date.now);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState<"photo"|"publish"|null>(null);
  const [dialog,setDialog] = useState<"publish"|"delete"|"discard"|null>(null);
  const file = useRef<HTMLInputElement>(null);
  const block = useRef(false);
  const canEdit = mayPublish(permissions) && Boolean(uid);
  const locked = !canEdit || !!busy || !!failure;
  const dirty = !same(home,current.home);
  const parsed = mobileHomeSchema.safeParse(home);
  const canPublish = !locked && dirty && parsed.success;
  const { slides } = home;
  const index = Math.max(0, slides.findIndex(s => s.id === selected));
  const slide = slides[index];
  const active = slides.filter(s => state(s,now) === "Active").length;
  const bad = slides.findIndex(s => s.startsAt && s.endsAt && Date.parse(s.startsAt)>=Date.parse(s.endsAt));
  const issue = parsed.success ? null : parsed.error.issues[0].path;
  const problem = !slides.some(s => s.enabled) ? "Enable at least one banner."
    : bad >= 0 ? "Banner " + (bad+1) + " must end after it starts."
    : issue ? "Check banner " + (Number(issue[1] ?? 0)+1) + " · " + String(issue[2] ?? "").toUpperCase() + " " + (labels[issue[3] as keyof typeof labels] || "content") : "";

  useLoaderEffect(async ({cancelled}) => {
    setLoading(true);
    setFailure(""); setNotice(""); setError("");
    const id = (await supabase.auth.getSession()).data.session?.user.id || "";
    if (cancelled()) return;
    setUid(id);
    try {
      const result = await readHome();
      if (cancelled()) return;
      const draft = recall(id,"draft");
      setSaved(draft && !same(result.home, draft.home) ? draft : null);
      setPrevious(recall(id,"previous"));
      setCurrent(result); setHome(result.home); setSelected(result.home.slides[0].id);
    } catch (err) { if (!cancelled()) setFailure(message(err)); }
    finally { if (!cancelled()) setLoading(false); }
  }, [reload]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()),30000);
    return () => clearInterval(timer);
  }, []);

  function change(next: MobileHome, pick = selected) {
    if (!canEdit || failure) return;
    setHome(next); setSelected(pick); setSaved(null); setNotice(""); setError("");
    const valid = mobileHomeSchema.safeParse(next);
    setLocal(valid.success && remember(uid,"draft",same(next,current.home) ? null : { home:next, stamp:current.stamp }));
  }
  function patch(partial: Partial<Banner>) {
    change({ ...home, slides:slides.map(s => s.id === slide.id ? {...s,...partial} : s) },slide.id);
  }
  function add(duplicate: boolean) {
    if (slides.length >= 6) return;
    const s = duplicate ? slide : defaultHome.slides[slides.length % 3];
    const id = crypto.randomUUID();
    change({...home,slides:[...slides,{...s,id,enabled:false}]},id);
    setNotice("New banner added. Turn on Show banner when it’s ready.");
  }
  function move(from: number, by: number) {
    const next = [...slides];
    next.splice(from+by,0,...next.splice(from,1));
    change({...home,slides:next},slides[from].id);
  }
  async function upload(input: File) {
    if (locked || block.current) return;
    block.current = true;
    setBusy("photo"); setError("");
    try { patch({ image:await uploadPhoto(uid,input) }); }
    catch (err) { setError(message(err)); }
    finally { block.current = false; setBusy(null); }
  }
  async function confirm() {
    if (locked || block.current) return;
    if (dialog === "delete" && slides.length > 1) {
      const next = slides.filter(s => s.id !== slide.id);
      change({...home,slides:next},next[Math.min(index,next.length-1)].id);
    } else if (dialog === "discard") change(current.home,current.home.slides[0].id);
    else if (dialog === "publish" && canPublish) {
      block.current = true;
      setBusy("publish"); setError("");
      try {
        const published = await publishHome(uid,current.stamp,home);
        remember(uid,"previous",current); remember(uid,"draft",null);
        setPrevious(current); setSaved(null); setCurrent(published); setHome(published.home);
        setNotice("Banners published in English and Somali. Refresh Home in the app to see changes.");
      } catch (err) { setFailure(message(err)); }
      finally { block.current = false; setBusy(null); }
    }
    setDialog(null);
  }

  if (loading || permissions.loading) return <PageHeader title="Mobile home" subtitle="Checking published banners…"/>;
  const timestamp = current.stamp ? new Date(current.stamp).toLocaleString("en-GB",{ timeZone:"Africa/Mogadishu",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit" })+" EAT" : "App defaults";
  const publish = <button className="admin-btn-primary" disabled={!canPublish} onClick={() => setDialog("publish")}><Send size={15}/> Publish banners</button>;
  return <div className="mh-root space-y-5">
    <PageHeader title="Mobile home" subtitle={"Unified Market · " + (failure ? "Publication unverified" : timestamp)}
      actions={<>{dirty && <button className="admin-btn-outline" disabled={locked} onClick={() => setDialog("discard")}><RotateCcw size={15}/> Discard</button>}{canEdit && publish}</>}/>
    {!canEdit && <p className="mh-alert">Read only. A publishing administrator can edit these banners.</p>}
    {failure && <div role="alert" className="mh-alert">{failure}<button onClick={() => setReload(n=>n+1)}><RefreshCw size={14}/> Reload banners</button></div>}
    {saved && canEdit && !failure && <div className="mh-alert">
      {saved.stamp === current.stamp ? "You have a saved draft on this device." : "An older draft is saved here. The published version has changed."}
      {saved.stamp === current.stamp && <button onClick={() => change(saved.home,saved.home.slides[0].id)}>Resume draft</button>}
      <button onClick={() => {remember(uid,"draft",null);setSaved(null);}}>Dismiss</button>
    </div>}
    {notice && <div className="mh-alert" data-success role="status"><Check size={16}/>{notice}</div>}
    {problem && <div className="mh-alert" role="alert">{problem}</div>}
    {parsed.success && !active && <p className="mh-alert">No banner is active right now. The app will show the three original banners until the next start time.</p>}
    <div className="mh-grid">
      <aside>
        <Preview slide={slide} slides={slides} lang={lang} select={id => !busy && setSelected(id)} />
        <section className="admin-card mh-list">
          <div className="mh-row"><h2>Banner order <small>{slides.length}/6</small></h2>
            {canEdit && <button className="admin-btn-outline" disabled={locked || slides.length>=6} onClick={() => add(false)}><Plus size={15}/>Add banner</button>}</div>
          {slides.map((s,i) => <div className="mh-item" data-selected={slide.id === s.id} key={s.id}>
            <button disabled={!!busy} onClick={() => setSelected(s.id)} aria-label={"Edit banner "+(i+1)} aria-pressed={slide.id === s.id}>
              <img alt="" src={picture(s)} data-tone={s.tone}/>
              <span><b>{s[lang].line1 || "Untitled"}</b><small data-status={state(s,now)}>{state(s,now)} · {destinations[s.action]}</small></span>
            </button>
            {canEdit && <><button aria-label={"Move banner "+(i+1)+" up"} disabled={locked || !i} onClick={() => move(i,-1)}><ArrowUp size={16}/></button>
            <button aria-label={"Move banner "+(i+1)+" down"} disabled={locked || i===slides.length-1} onClick={() => move(i,1)}><ArrowDown size={16}/></button></>}
          </div>)}
          <fieldset disabled={locked} className="mh-row mh-rotate">
            <label><input type="checkbox" checked={home.autoplay} onChange={e => change({...home,autoplay:e.target.checked})}/>Auto-rotate</label>
            <select aria-label="Seconds per banner" className="admin-input" disabled={!home.autoplay} value={home.rotationSeconds} onChange={e=>change({...home,rotationSeconds:Number(e.target.value)})}>
              {Array.from({length:13},(_,n)=><option key={n} value={n+3}>{n+3} seconds</option>)}
            </select>
          </fieldset>
        </section>
      </aside>
      <div className="mh-main">
        <section className="admin-card mh-edit">
          <div className="mh-row">
            <h2>Banner {index+1}</h2>
            <div className="admin-segment" role="group" aria-label="Edit language">
              <button aria-pressed={lang==="en"} onClick={()=>setLang("en")}>English</button>
              <button aria-pressed={lang==="so"} onClick={()=>setLang("so")}>Soomaali</button>
            </div>
          </div>
          <fieldset disabled={locked}>
            <div className="mh-row mh-visible"><label><input type="checkbox" checked={slide.enabled} onChange={e => patch({enabled:e.target.checked})}/>Show banner</label>
              {canEdit && <div><button aria-label="Duplicate banner" title="Duplicate banner" disabled={slides.length>=6} onClick={()=>add(true)}><Copy size={16}/></button>
              <button aria-label="Delete banner" title="Delete banner" disabled={slides.length===1} onClick={()=>setDialog("delete")}><Trash2 size={16}/></button></div>}</div>
            <div className="mh-pair">
              {(["line1","line2","cta"] as const).map(key => {
                const max = key === "cta" ? 20 : 22;
                return <label key={key}><span>{labels[key]} <small aria-hidden>{[...slide[lang][key]].length}/{max}</small></span>
                  <input className="admin-input" lang={lang} value={slide[lang][key]} maxLength={max} aria-label={labels[key]} onChange={e=>patch({[lang]:{...slide[lang],[key]:e.target.value}})}/>
                </label>;
              })}
              <label><span>Button destination</span><select className="admin-input" value={slide.action} onChange={e=>patch({action:e.target.value as Banner["action"]})}>
                {Object.entries(destinations).map(([value,name]) => <option value={value} key={value}>{name}</option>)}
              </select></label>
            </div>
            <p>Use <code>{"{city}"}</code> for the customer’s city. Complete both languages before publishing.</p>
            <div className="mh-divider"><h3>Banner photo</h3>
              <div className="mh-art">
                {(Object.keys(artwork) as Banner["art"][]).map(art => <button key={art} aria-pressed={!slide.image && slide.art === art} onClick={() => patch({art,image:null})}>
                  <img src={builtIn(art)} alt=""/><span>{artwork[art]}</span>
                </button>)}
                <button aria-pressed={!!slide.image} onClick={()=>file.current?.click()}>{slide.image ? <img alt="" src={slide.image}/> : <ImagePlus size={22}/>}<span>{busy==="photo" ? "Uploading…" : slide.image ? "Replace" : "Upload"}</span></button>
                <input ref={file} aria-label="Upload banner photo" type="file" hidden accept="image/jpeg,image/webp,image/png" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void upload(f);}}/>
              </div>
              <p>Square crop · JPG, PNG or WebP up to 12 MB. Photos become public when uploaded, even in drafts.</p>
              {error && <p className="mh-alert" role="alert">{error}</p>}
            </div>
            <div className="mh-tones">{(["orange","peach","ink"] as const).map(tone =>
              <button key={tone} aria-pressed={slide.tone === tone} onClick={()=>patch({tone})}><i data-tone={tone}/>{tone}</button>
            )}</div>
            <div className="mh-divider"><h3><Clock3 size={16}/> Schedule <small>East Africa · UTC+3</small></h3>
              <div className="mh-pair">
                {(["startsAt","endsAt"] as const).map(key => <label key={key}><span>{key==="startsAt"?"Starts":"Ends"}</span>
                  <input type="datetime-local" className="admin-input" max="9999-12-31T23:59" value={fieldTime(slide[key])} onChange={e=>{if(e.target.validity.valid)patch({[key]:dbTime(e.target.value)});}}/>
                </label>)}
              </div><p>Leave dates blank to run continuously.</p>
            </div>
          </fieldset>
          <div className="mh-row mh-footer">
            <small>{dirty ? local ? "Draft saved on this device" : "Unsaved changes in this tab" : active+" active now"}</small>
            {previous && canEdit && !dirty && <button disabled={locked} onClick={()=>change(previous.home, previous.home.slides[0].id)}><RotateCcw size={14}/>Restore previous to draft</button>}
            {canEdit && dirty && <button disabled={!canPublish} className="admin-btn-primary" onClick={()=>setDialog("publish")}>Review &amp; publish<ChevronRight size={15}/></button>}
          </div>
        </section>
        <section className="admin-card mh-related"><h3>Unified Market 1.0.0 · Android build 7+</h3>
          <p>{Number(androidDownload.build) < 7 ? "The current Android download is build "+androidDownload.build+". Published banners will appear on build 7 or newer." : "Customers see changes when they open or refresh Home. Earlier builds keep their original banners."}</p>
          <nav><Link href="/admin/trending/?tab=mobile">Product pins <ArrowRight size={14}/></Link><Link href="/admin/market-search/">Unified search <ArrowRight size={14}/></Link>
          <Link href="/admin/landing/">Website <ArrowRight size={14}/></Link></nav>
        </section>
      </div>
    </div>
    <ConfirmDialog open={!!dialog} loading={!!busy} danger={dialog!=="publish"} onCancel={()=>setDialog(null)} onConfirm={confirm}
      title={dialog==="publish"?"Publish mobile home?":dialog==="delete"?"Remove this banner?":"Discard this draft?"}
      message={dialog==="publish" ? "Publish both languages and the full schedule. " + (active ? active+" of "+slides.length+" banners will be active now." : "Original banners will show until the next start time.") : dialog==="delete" ? "This removes the banner from your draft. Customers will see the change only after publishing." : "The editor will return to the published banners."}
      confirmText={dialog==="publish"?"Publish now":dialog==="delete"?"Remove":"Discard draft"} />
  </div>;
}
