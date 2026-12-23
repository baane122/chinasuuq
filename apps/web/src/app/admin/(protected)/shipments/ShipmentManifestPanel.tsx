"use client";
import {useState} from "react";
import Link from "next/link";
import {Package,RefreshCw,ArrowRight} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useLoaderEffect} from "@/lib/useLoaderEffect";
type Row={package_id:string;order_id:string|null};
type PackageRow={id:string;barcode:string;status:string;weight_kg:number|null};
export default function ShipmentManifestPanel({shipmentId,recordedCount}:{shipmentId:string;recordedCount:number}){
 const [rows,setRows]=useState<Row[]>([]),[packages,setPackages]=useState<Record<string,PackageRow>>({}),[busy,setBusy]=useState(true),[error,setError]=useState(""),[reload,setReload]=useState(0),[capped,setCapped]=useState(false);
 useLoaderEffect(async({cancelled})=>{
  setBusy(true);setError("");setRows([]);setPackages({});setCapped(false);
  try{
   const result=await supabase.from("shipment_packages").select("package_id,order_id").eq("shipment_id",shipmentId).limit(101).abortSignal(AbortSignal.timeout(8000));
   if(result.error||!Array.isArray(result.data))throw Error("links");
   const links=result.data as Row[];const sample=links.slice(0,100);const ids=[...new Set(sample.map(x=>x.package_id).filter(Boolean))];
   const pkg=ids.length?await supabase.from("warehouse_packages").select("id,barcode,status,weight_kg").in("id",ids).abortSignal(AbortSignal.timeout(8000)):{data:[],error:null};
   if(cancelled())return;
   setRows(sample);setCapped(links.length>100);
   if(pkg.error){setError("Package details unavailable. Assignment links are shown.");return;}
   setPackages(Object.fromEntries(((pkg.data||[]) as PackageRow[]).map(x=>[x.id,x])));
  }catch{if(!cancelled())setError("Could not verify the shipment manifest.");}finally{if(!cancelled())setBusy(false);}
 },[shipmentId,reload]);
 return <section aria-label="Warehouse manifest" className="rounded-xl border border-[var(--admin-border)] p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-semibold"><Package size={17}/>Warehouse manifest</h3><button disabled={busy} className="admin-btn-outline" onClick={()=>setReload(x=>x+1)}><RefreshCw size={14}/>Refresh</button></div>
  <p className="text-xs text-[var(--admin-text-muted)]">Actual package assignments, not inferred from matching orders. Recorded shipment count: {recordedCount>0?recordedCount:"Not recorded"}.</p>
  {busy?<p role="status">Loading assignments…</p>:<>
   {error&&<p role="alert" className="text-xs text-error">{error}</p>}
   {capped&&<p className="text-xs">Showing the first 100 assignment links.</p>}
   {!error&&!rows.length&&<p className="text-xs">No package assignments recorded.</p>}
   {rows.map((row,i)=>{const p=packages[row.package_id];return <div key={row.package_id+"-"+i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--admin-surface-2)] p-3">
    <div className="min-w-0"><p className="break-all font-semibold text-sm">{p?.barcode||row.package_id}</p><p className="text-xs text-[var(--admin-text-muted)]">{p?.status||"Details unavailable"} · {p?.weight_kg!=null?p.weight_kg+" kg":"Weight not recorded"}</p></div>
    <Link href={"/admin/warehouse/?package="+encodeURIComponent(row.package_id)} className="admin-btn-outline text-xs">View package <ArrowRight size={14}/></Link>
    {row.order_id&&<Link href={"/admin/orders?open="+encodeURIComponent(row.order_id)} className="text-xs font-semibold text-[var(--action)]">Review order</Link>}
   </div>;})}
  </>}
 </section>;
}
