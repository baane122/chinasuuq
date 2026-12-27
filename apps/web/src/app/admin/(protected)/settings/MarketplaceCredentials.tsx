"use client";

import { useState } from "react";
import Link from "next/link";
import { KeyRound, LockKeyhole, RefreshCw, CheckCircle2 } from "lucide-react";
import { edgeFetch } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import s from "./platform-controls.module.css";
type Provider = "apish"|"apify";
type Status = {provider:Provider;configured:boolean;updated_at:string|null};
type Reply = {ok:boolean;can_manage?:boolean;providers?:Status[];activation?:string;error?:string};
const providers = [{id:"apish" as const,name:"API.SH",description:"Marketplace product lookups and supported search methods."},{id:"apify" as const,name:"Apify",description:"Supported marketplace actors and search requests."}];

export function MarketplaceCredentials() {
  const [rows,setRows]=useState<Status[]>([]);
  const [keys,setKeys]=useState<Record<Provider,string>>({apish:"",apify:""});
  const [canManage,setCanManage]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState<Provider|null>(null);
  const [notice,setNotice]=useState<{ok:boolean;text:string}|null>(null);
  const [revision,setRevision]=useState(0);
  const [verified,setVerified]=useState(false);
  useLoaderEffect(async ({cancelled})=>{
    setLoading(true);setCanManage(false);setVerified(false);setRows([]);setKeys({apish:"",apify:""});
    try {
      // Use the same authenticated helper as AI settings. The SDK's global
      // x-timeout header is not accepted by the credential endpoint.
      const data=await edgeFetch<Reply>("marketplace-credentials",{method:"GET",timeoutMs:15000});
      if(cancelled())return;
      if(data?.ok!==true||!Array.isArray(data.providers)||typeof data.can_manage!=="boolean"){
        const message = data?.error==="session_unverified"||data?.error==="sign_in_required"
          ? "Sign in again to verify your session."
          : data?.error==="active_staff_required"
            ? "An active staff account is required to view provider settings."
            : "Could not verify the protected key store. Refresh to try again.";
        setNotice({ok:false,text:message});return;
      }
      setRows(data.providers);setCanManage(data.can_manage);setVerified(true);
    }catch{if(!cancelled())setNotice({ok:false,text:"Marketplace key status could not be loaded."});}
    finally{if(!cancelled())setLoading(false);}
  },[revision]);

  async function save(provider:Provider){
    const key=keys[provider].trim();
    if(!canManage||loading||saving||key.length<10||key.length>4096||/[\s\u0000-\u001f\u007f*•]/.test(key)||key.includes("..."))return;
    setSaving(provider);setNotice(null);
    try{
      const data=await edgeFetch<Reply>("marketplace-credentials",{method:"POST",timeoutMs:15000,body:{provider,api_key:key}});
      const row=data?.providers?.find(item=>item.provider===provider && item.configured===true);
      if(data?.ok!==true||!row){
        setNotice({ok:false,text:"Could not confirm a saved key. Refresh its status before retrying."});return;
      }
      setRows(old=>[...old.filter(item=>item.provider!==provider),row]);setKeys(old=>({...old,[provider]:""}));
      setNotice({ok:true,text:"Protected key saved. Marketplace activation and budget limits remain unchanged."});
    }catch{setNotice({ok:false,text:"Could not confirm the save. Refresh its status before retrying."});}
    finally{setSaving(null);}
  }
  return <section className={s.health} aria-label="Marketplace API credentials">
    <div className={s.healthTop}><div><div className={s.eyebrow}><LockKeyhole size={15}/> MARKETPLACE API KEYS</div><h3>Protected provider credentials</h3><p>Add an existing provider key here. Saving a key does not activate search or spend credits.</p></div><button type="button" className="admin-btn-outline" disabled={loading||!!saving} onClick={()=>{setNotice(null);setRevision(v=>v+1);}}><RefreshCw size={14}/>Refresh</button></div>
    {notice&&<p role={notice.ok?"status":"alert"} className={notice.ok?"text-success":"text-error"}>{notice.text}</p>}
    {loading&&<p role="status">Reading provider status…</p>}
    <div className={s.providerGrid}>{providers.map(provider=>{
      const row=rows.find(item=>item.provider===provider.id);
      const value=keys[provider.id];
      return <div key={provider.id}>
        <div className={s.controlTop}><KeyRound size={20}/><strong>{provider.name}</strong><span className={s.badge} data-state={row?.configured?"attention":row?"unverified":"unavailable"}>{row?.configured?"Key stored":row?"No saved key":"Unverified"}</span></div>
        <p>{provider.description}</p>
        {row?.updated_at&&<small>Last rotated {new Date(row.updated_at).toLocaleString()}</small>}
        {canManage&&!loading&&<form onSubmit={event=>{event.preventDefault();void save(provider.id);}} className="mt-3 grid gap-2">
          <label className="text-xs font-semibold" htmlFor={provider.id+"-key"}>{provider.name} {provider.id==="apify"?"API token":"API key"}</label>
          <input id={provider.id+"-key"} className="admin-input" type="password" autoComplete="new-password" placeholder={row?.configured?"Enter a replacement key":provider.id==="apify"?"Paste Apify token":"Paste API key"} value={value} onChange={event=>setKeys(old=>({...old,[provider.id]:event.target.value}))} maxLength={4096} disabled={!!saving}/>
          <button type="submit" className="admin-btn-primary" disabled={!!saving||value.trim().length<10||/[\s\u0000-\u001f\u007f*•]/.test(value.trim())||value.includes("...")}>{saving===provider.id?"Saving…":<><CheckCircle2 size={14}/>{row?.configured?"Replace":"Save"} {provider.name} {provider.id==="apify"?"token":"key"}</>}</button>
        </form>}
      </div>;
    })}</div>
    {verified&&!loading&&!canManage&&<p>Key entry requires an active super admin or staff member with Manage Roles permission.</p>}
    <p><Link href="/admin/market-search/" className="font-semibold">Unified Search</Link> controls marketplace connection status and allowances. The private gateway and source permissions must be configured separately before live results can work.</p>
  </section>;
}
