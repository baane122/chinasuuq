"use client";

import Link from "next/link";
import { ArrowUpRight, Smartphone, PanelsTopLeft, MessageCircle, ScanSearch, ShieldCheck, Activity, Database, Globe, KeyRound, Download, RefreshCw } from "lucide-react";
import { useState, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { androidDownload } from "@/lib/androidDownload";
import { useAdminPermissions } from "@/lib/admin/permissions";
import s from "./platform-controls.module.css";

const tools = [
  { name: "Mobile home", desc: "Publish banners, artwork, rotation and bilingual copy.", label: "Mobile · build 7+", href: "/admin/mobile/", Icon: Smartphone },
  { name: "Website studio", desc: "Publish the landing page, its visuals and customer calls to action.", label: "Live web editor", href: "/admin/landing/", Icon: PanelsTopLeft },
  { name: "WhatsApp templates", desc: "Edit and preview order, quote and support messages.", label: "Web & mobile", href: "/admin/whatsapp/", Icon: MessageCircle },
  { name: "Unified search", desc: "Manage marketplace methods, permission checks and provider usage limits.", label: "Integration control", href: "/admin/market-search/", Icon: ScanSearch },
];

export function PlatformBanner() {
  return <div className={s.hero}>
    <div><div className={s.eyebrow}><Activity size={13}/> CONTROL CENTER · UNIFIED MARKET</div>
      <h2>One platform. In your control.</h2>
      <p>Manage the storefront, app, operations and service connections in one workspace.</p>
    </div>
    <div className={s.release}><Smartphone size={22}/><div><span>Android download</span><strong>v{androidDownload.version} · Build {androidDownload.build}</strong></div><a href={androidDownload.href} download aria-label="Download current Android APK"><Download size={18}/></a></div>
  </div>;
}

export function PlatformControls() {
  return <section className={s.controls} aria-label="App and website controls">
    {tools.map(({ name, desc, label, href, Icon }) => (
      <Link key={name} href={href} className={s.control}>
        <div className={s.controlTop}><span className={s.icon}><Icon size={22}/></span><span className={s.tag}>{label}</span><ArrowUpRight size={18}/></div>
        <h3>{name}</h3><p>{desc}</p><span className={s.open}>Open editor <ArrowUpRight size={14}/></span>
      </Link>
    ))}
  </section>;
}

type CheckState = "ready" | "attention" | "unavailable" | "unverified";
type Check = { name: string; source: string; state: CheckState; detail: string; ms?: number };
const marks: Record<CheckState, string> = {ready:"Reachable", attention:"Review", unavailable:"Unavailable", unverified:"Not measured"};
type Result = Pick<Check, "state" | "detail">;
const timeout = () => AbortSignal.timeout(8000);
async function timed(name: string, source: string, run: () => Promise<Result>): Promise<Check> {
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([run(), new Promise<Result>(resolve => {
      timer = setTimeout(() => resolve({state:"unavailable",detail:"No response before the check timed out."}), 10000);
    })]);
    return { name, source, ...result, ms: Math.round(performance.now() - start) };
  } catch {
    return { name, source, state:"unavailable", detail:"Could not confirm a response.", ms:Math.round(performance.now()-start) };
  } finally { if (timer) clearTimeout(timer); }
}
async function publication(table: string, key: string): Promise<Result> {
  const { data, error } = await supabase.from(table).select("updated_at").eq("key",key).limit(1).abortSignal(timeout());
  if (error || !Array.isArray(data)) return { state:"unavailable", detail:"Publication store could not be read." };
  return { state:"ready", detail:data.length ? "Published " + new Date(data[0].updated_at).toLocaleString() : "Built-in defaults · no custom publication yet." };
}
async function website(path: string, apk = false): Promise<Result> {
  const res = await fetch(path, {method:"HEAD",cache:"no-store",signal:timeout()});
  if (!res.ok) return {state:"unavailable",detail:"HTTP "+res.status};
  if (apk) {
    const size = Number(res.headers.get("content-length"));
    if (!size || size <= 0) return {state:"attention",detail:"Download responded, file size could not be verified."};
    if (Math.abs(size / 1_000_000 - Number(androidDownload.megabytes)) > 0.15) return {state:"attention",detail:"Download size differs from the release manifest. Verify the APK before sharing."};
    return {state:"ready",detail:"Download is available · "+(size / 1_000_000).toFixed(1)+" MB. Not an installed-device test."};
  }
  return {state:"ready",detail:"Public page returned HTTP "+res.status+"."};
}

export function PlatformHealth() {
  const perms = useAdminPermissions();
  const [items,setItems] = useState<Check[]>([]);
  const [checked,setChecked] = useState<string>("");
  const [busy,setBusy] = useState(false);
  const checking = useRef(false);
  const canSearch = perms.isSuperAdmin || (perms.configured && !perms.checksFailed && perms.grants.has("manage_roles"));

  async function checkAll() {
    if (checking.current) return;
    checking.current = true; setBusy(true); setItems([]);
    const jobs = [
      timed("Public website","HTTP · same origin",()=>website("/")),
      timed("Database API","Supabase · scoped read",async()=>{
        const {error,data} = await supabase.from("landing_page").select("key").limit(1).abortSignal(timeout());
        return error||!Array.isArray(data)?{state:"unavailable",detail:"Database read failed."}:{state:"ready",detail:"Read completed without accessing customer records."};
      }),
      timed("Landing content","Published configuration",()=>publication("landing_page","landing_page_v1")),
      timed("Mobile home","Published configuration",()=>publication("mobile_home","home_v1")),
      timed("WhatsApp content","Published configuration",()=>publication("whatsapp_templates","templates_v1")),
      timed("Android APK","Download · build "+androidDownload.build,()=>website(androidDownload.href,true)),
      timed("AI settings API","Server metadata · no inference",async()=>{
        const {data,error} = await supabase.functions.invoke("ai-settings",{method:"GET",timeout:8000});
        if(error || !data) return {state:"unavailable",detail:"AI configuration service did not return a valid response."};
        if(data.error==="not_configured" || data.is_configured===false) return {state:"attention",detail:"No confirmed global provider configured. Review API Provider."};
        if(data.ok===true && data.is_configured===true) return {state:"ready",detail:"Provider configuration reachable. No live AI call made."};
        return {state:"unavailable",detail:"Provider configuration could not be verified."};
      }),
      timed("Marketplace API","Usage control · no credits consumed",async()=>{
        if(!canSearch) return {state:"unverified",detail:"Provider status requires authorized management access."};
        const {data}=await supabase.auth.getSession();
        if(!data.session) return {state:"unavailable",detail:"Sign in to check the gateway."};
        const response=await fetch("/api/admin/marketplace-usage",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+data.session.access_token},body:JSON.stringify({action:"read"}),signal:timeout()});
        if(response.status===503) return {state:"attention",detail:"Gateway setup or server connection still required."};
        if(response.status===403) return {state:"unverified",detail:"Management access rejected."};
        if(!response.ok) return {state:"unavailable",detail:"Usage service responded HTTP "+response.status+"."};
        const result=await response.json();
        if(!Array.isArray(result.availability)||!Array.isArray(result.budgets)) return {state:"unavailable",detail:"Unrecognized status response."};
        const methods=result.availability.flatMap((entry:Record<string,unknown>)=>[entry.text,entry.photo,entry.link]).filter((v:unknown)=>v==="configured");
        return methods.length ? {state:"ready",detail:methods.length+" configured search methods. No product query made."}:{state:"attention",detail:"No configured marketplace methods confirmed."};
      }),
      Promise.resolve<Check>({name:"Installed mobile runtime",source:"Device telemetry",state:"unverified",detail:"App startup, crashes and iOS installation need a real device or configured telemetry."}),
    ];
    try {
      setItems(await Promise.all(jobs)); setChecked(new Date().toLocaleString());
    } finally { checking.current=false; setBusy(false); }
  }

  const ready=items.filter(item=>item.state==="ready").length;
  return <section className={s.health} aria-label="Platform health">
    <div className={s.healthTop}><div><div className={s.eyebrow}><ShieldCheck size={15}/> LIVE DIAGNOSTICS</div><h3>Platform health</h3><p>{checked ? "Last checked "+checked : "Run a fresh check. No test orders, messages or paid searches."}</p></div><button className="admin-btn-primary" disabled={busy||perms.loading} onClick={checkAll}><RefreshCw size={15} className={busy?"animate-spin":""}/>{busy?"Checking…":"Run health check"}</button></div>
    <div className={s.metrics}><div><strong>{items.length ? ready+" / "+items.length : "—"}</strong><span>Reachable checks</span></div><div><strong>{items.length ? items.filter(i=>i.state==="attention"||i.state==="unavailable").length : "—"}</strong><span>Needs review</span></div><div><strong>{items.length ? items.filter(i=>i.state==="unverified").length : "—"}</strong><span>Not measured</span></div></div>
    {busy && <p role="status">Checking independent services…</p>}
    {!busy && items.length===0 && <p className={s.empty}>No health checks run yet. Results are a point-in-time check, not uptime or device telemetry.</p>}
    <div className={s.checkList}>{items.map(item=><div key={item.name} className={s.check}>
      <span className={s.icon}>{item.name.includes("API")?<KeyRound size={18}/>:item.name.includes("Database")?<Database size={18}/>:item.name.includes("mobile")||item.name.includes("APK")?<Smartphone size={18}/>:<Globe size={18}/>}</span>
      <div><strong>{item.name}</strong><small>{item.source}</small><p>{item.detail}</p></div>
      <div className={s.checkStatus}><span className={s.badge} data-state={item.state}>{marks[item.state]}</span>{typeof item.ms==="number"&&<small>{item.ms} ms</small>}</div>
    </div>)}</div>
  </section>;
}

export function ApiConnectionsIntro() {
  return <section className={s.health}>
    <div className={s.healthTop}><div><div className={s.eyebrow}><KeyRound size={15}/> API CONNECTIONS</div><h3>Provider configuration</h3><p>Manage marketplace and AI provider credentials securely. Live marketplace activation is separate from key storage.</p></div><Link className="admin-btn-outline" href="/admin/market-search/">Marketplace setup <ArrowUpRight size={15}/></Link></div>

  </section>;
}
