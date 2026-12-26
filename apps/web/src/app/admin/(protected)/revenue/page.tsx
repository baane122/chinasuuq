"use client";
import { useState, useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight, Calculator, CircleDollarSign, Download, RefreshCw, Wallet, TrendingUp, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/admin/ui";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { supabase } from "@/lib/supabase";
import { COST_FIELDS, cents, tier, orderProfit, type FinanceOrder, type Costs, type CostField } from "@/lib/admin/order-profit";
import { downloadCsv, toCsv } from "@/lib/admin/csv";
const money = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const labels: Record<CostField,string> = {
 supplier_usd:"Actual supplier cost", logistics_usd:"Freight, duties & delivery paid", payment_usd:"Payment / FX fees",
 operations_usd:"Handling, staff & allocated overhead", credits_usd:"Refunds / credits / discounts not in order total",
};
const inputClass = "w-full min-w-0 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] px-3 py-2.5 text-sm text-[var(--admin-text)] outline-none focus:ring-2 focus:ring-orange-500";
const MUTED = "text-[var(--admin-text-muted)]";
function Metric({title,value,detail,icon:Icon}:{title:string;value:string;detail:string;icon:typeof Wallet}){
 return <div className="admin-card min-w-0 p-4 sm:p-5"><div className="flex items-center justify-between gap-2"><p className="admin-eyebrow">{title}</p><div className="rounded-xl bg-orange-500/10 p-2 text-orange-600 dark:text-orange-300"><Icon size={20}/></div></div><p className="mt-3 break-words text-2xl font-bold tracking-tight tabular-nums">{value}</p><p className={`mt-2 text-xs ${MUTED}`}>{detail}</p></div>;
}
function CostEditor({order,record,refresh,close}:{order:FinanceOrder;record?:Costs;refresh:()=>void;close:()=>void}){
 const [draft,setDraft]=useState(()=>Object.fromEntries(COST_FIELDS.map(k=>[k,record?.[k] == null ? "" : String(record[k])])) as Record<CostField,string>);
 const [saving,setSaving]=useState(false);const [error,setError]=useState("");const [confirmDelete,setConfirmDelete]=useState(false);
 const values=Object.fromEntries(COST_FIELDS.map(k=>[k,draft[k].trim()===""?null:cents(draft[k])])) as Record<CostField,number|null>;
 const invalid=COST_FIELDS.some(k=>draft[k].trim()!==""&&values[k]===null);
 const result=orderProfit(order,{order_id:order.id,...Object.fromEntries(COST_FIELDS.map(k=>[k,values[k]===null?null:values[k]!/100]))} as Costs);
 async function save(remove=false){
  if(saving||(!remove&&invalid))return; setSaving(true);setError("");
  try{
   const payload=Object.fromEntries(COST_FIELDS.map(k=>[k,values[k]===null?null:values[k]!/100]));
   const request=remove?supabase.from("order_profit_costs").delete().eq("order_id",order.id).eq("updated_at",record?.updated_at??"")
    :record?supabase.from("order_profit_costs").update(payload).eq("order_id",order.id).eq("updated_at",record.updated_at!)
    :supabase.from("order_profit_costs").insert({order_id:order.id,...payload});
   const res=await request.select("order_id").maybeSingle();
   if(res.error||!res.data)throw new Error("Cost record was not changed. Check your access, or refresh if another staff member edited it.");
   refresh();close();
  }catch(e){setError(e instanceof Error?e.message:"Could not save costs.");}finally{setSaving(false);}
 }
 return <section className="admin-card space-y-4 p-4 sm:p-6" aria-label="Order cost editor">
  <div className="flex flex-wrap justify-between items-start gap-2"><div><p className="admin-eyebrow">Finance ledger · USD</p><h2 className="mt-1 text-xl font-bold">Costs for {order.reference||order.id.slice(0,8)}</h2><p className={`mt-1 text-xs ${MUTED}`}>Blank means unknown. Enter 0 only for a confirmed zero cost.</p></div><button className="admin-btn-outline" onClick={close} disabled={saving}>Close</button></div>
  <div className="grid gap-3 sm:grid-cols-2">{COST_FIELDS.map(k=><label key={k} className="flex min-w-0 flex-col gap-1 text-sm font-medium">{labels[k]}<input className={inputClass} inputMode="decimal" value={draft[k]} onChange={e=>setDraft(d=>({...d,[k]:e.target.value}))} placeholder="Not recorded" disabled={saving}/></label>)}</div>
  <div className="grid grid-cols-2 gap-3 rounded-xl bg-orange-500/10 p-4"><div><p className="admin-eyebrow">Recorded costs</p><strong>{money(result.cost)}</strong></div><div><p className="admin-eyebrow">Order contribution</p><strong className={result.profit!==null&&result.profit<0?"text-red-600 dark:text-red-300":""}>{money(result.profit)}</strong></div></div>
  {invalid&&<p role="alert" className="text-sm text-red-600">Use non-negative USD amounts with up to two decimal places.</p>}{error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
  <div className="flex flex-wrap gap-2"><button onClick={()=>void save()} disabled={saving||invalid} className="admin-btn-primary min-h-11">{saving?"Saving…":"Save costs"}</button>{record&&<button className="admin-btn-outline min-h-11" onClick={()=>setConfirmDelete(true)} disabled={saving}>Clear cost record</button>}</div>
  {confirmDelete&&<div role="alert" className="rounded-xl border border-orange-500/30 p-3 text-sm">Clear this internal cost record? The order and payments will not change.<div className="mt-2 flex gap-2"><button onClick={()=>void save(true)} disabled={saving} className="admin-btn-outline">Yes, clear</button><button onClick={()=>setConfirmDelete(false)} disabled={saving} className="admin-btn-outline">Cancel</button></div></div>}
 </section>;
}
export default function RevenuePage(){
 const [days,setDays]=useState(30),[version,setVersion]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[denied,setDenied]=useState(false);
 const [orders,setOrders]=useState<FinanceOrder[]>([]),[records,setRecords]=useState<Costs[]>([]),[count,setCount]=useState(0);
 const [search,setSearch]=useState(""),[filter,setFilter]=useState("all"),[selected,setSelected]=useState<string|null>(null);
 const [scenario,setScenario]=useState("1000"),[scenarioCost,setScenarioCost]=useState("");
 useLoaderEffect(async({cancelled})=>{
  setLoading(true);setError("");setDenied(false);
  try{
   const gate=await supabase.rpc("can_manage_order_profit");
   if(cancelled())return;
   if(gate.error)throw new Error("Finance access could not be verified. Refresh to retry.");
   if(gate.data!==true){setDenied(true);setOrders([]);setRecords([]);return;}
   const since=new Date();since.setUTCDate(since.getUTCDate()-days+1);since.setUTCHours(0,0,0,0);
   const res=await supabase.from("orders").select("id, reference, status, payment_status, currency, subtotal_usd, service_fee_usd, total_usd, amount_paid_usd, shipping_estimate_usd, created_at",{count:"exact"}).gte("created_at",since.toISOString()).order("created_at",{ascending:false}).order("id",{ascending:false}).range(0,999);
   if(cancelled())return;
   if(res.error||!res.data||res.count===null)throw new Error("Orders could not be loaded. No totals are available.");
   const rows=res.data as FinanceOrder[];const costs:Costs[]=[];
   for(let i=0;i<rows.length;i+=100){
    const r=await supabase.from("order_profit_costs").select("order_id,supplier_usd,logistics_usd,payment_usd,operations_usd,credits_usd,updated_at").in("order_id",rows.slice(i,i+100).map(o=>o.id));
    if(cancelled())return;if(r.error||!r.data)throw new Error("Cost ledger could not be loaded. No profit figures are available.");costs.push(...r.data as Costs[]);
   }
   setOrders(rows);setRecords(costs);setCount(res.count);
  }catch(e){if(!cancelled()){setError(e instanceof Error?e.message:"Could not load finance data.");setOrders([]);setRecords([]);setCount(0);}}
  finally{if(!cancelled())setLoading(false);}
 },[days,version]);
 const byId=useMemo(()=>new Map(records.map(r=>[r.order_id,r])),[records]);
 const rows=useMemo(()=>orders.map(o=>({o,p:orderProfit(o,byId.get(o.id))})),[orders,byId]);
 const active=rows.filter(r=>!r.p.excluded);
 const sum=(key:"fee"|"goods"|"profit")=>{const present=active.filter(r=>r.p[key]!==null);return {n:present.length,value:present.length?present.reduce((a,r)=>a+r.p[key]!,0):null};};
 const commission=sum("fee"),goods=sum("goods"),complete=sum("profit"),realized=active.filter(r=>r.p.realized);
 const eligible=active.filter(r=>r.p.expected), targetTotal=eligible.length?eligible.reduce((a,r)=>a+r.p.expected!.commission,0):null;
 const buckets=[8,6,5].map(rate=>({rate,orders:eligible.filter(r=>r.p.expected!.rate===rate)}));
 const filtered=rows.filter(({o,p})=>(!search||String(o.reference||o.id).toLowerCase().includes(search.toLowerCase()))&&(filter==="all"||filter==="missing"&&p.missing>0||filter==="realized"&&p.realized||filter==="excluded"&&p.excluded));
 const chosen=orders.find(o=>o.id===selected);
 const simulated=tier(cents(scenario)),extra=cents(scenarioCost);
 function exportRows(){downloadCsv("chinasuuq-order-profit",toCsv([
  {header:"Order",value:r=>r.o.reference||r.o.id},{header:"Status",value:r=>r.o.status},{header:"Merchandise USD",value:r=>r.p.goods===null?null:r.p.goods/100},
  {header:"Booked commission USD",value:r=>r.p.fee===null?null:r.p.fee/100},{header:"Target commission USD",value:r=>r.p.expected?r.p.expected.commission/100:null},
  {header:"Total billed USD",value:r=>r.p.total===null?null:r.p.total/100},{header:"Amount paid USD",value:r=>r.p.paid===null?null:r.p.paid/100},{header:"Recorded cost USD",value:r=>r.p.cost===null?null:r.p.cost/100},
  {header:"Order contribution USD",value:r=>r.p.profit===null||r.p.excluded?null:r.p.profit/100},{header:"Delivered fully paid and costs recorded",value:r=>r.p.realized?"yes":"no"},
 ],filtered));}
 return <div className="space-y-5 min-w-0">
  <PageHeader title="Revenue & profitability" eyebrow="Mission Control / Finance" subtitle="Track the service commission, actual costs and contribution per order." actions={<><Link className="admin-btn-outline" href="/admin/payments/">Payments <ArrowUpRight size={14}/></Link><button className="admin-btn-outline" disabled={loading} onClick={()=>{setSelected(null);setVersion(v=>v+1);}}><RefreshCw size={15}/> Refresh</button></>}/>
  {denied?<div role="alert" className="admin-card p-5">This desk is restricted to active admins and finance staff with payment verification access.</div>:loading?<div className="admin-card p-5" role="status">Loading finance records…</div>:error?<div className="admin-card p-5 text-red-600 dark:text-red-300" role="alert">{error}</div>:<>
  <div className="flex flex-wrap items-center gap-2"><span className={`text-xs ${MUTED}`}>Created date · UTC</span>{[7,30,90,365].map(d=><button key={d} onClick={()=>{setDays(d);setSelected(null);}} aria-pressed={d===days} className={d===days?"admin-btn-primary":"admin-btn-outline"}>{d} days</button>)}<span className={`text-xs ${MUTED}`}>{rows.length} of {count} orders loaded</span></div>
  {count>orders.length&&<div role="alert" className="admin-card p-3 text-sm"><AlertTriangle size={16} className="inline mr-2"/>Partial window: totals cover only the latest {orders.length} orders. Choose a shorter range for full totals.</div>}
  <div className="desk-finance grid grid-cols-2 gap-3 xl:grid-cols-4">
   <Metric title="Goods value" value={money(goods.value)} detail={`${goods.n}/${active.length} active orders with values · not income`} icon={Wallet}/>
   <Metric title="Booked commission" value={money(commission.value)} detail={`${commission.n}/${active.length} active orders · before expenses`} icon={CircleDollarSign}/>
   <Metric title="Calculable contribution" value={money(complete.value)} detail={`${complete.n}/${active.length} active orders with all costs`} icon={Calculator}/>
   <Metric title="Delivered & fully paid" value={money(realized.length?realized.reduce((a,r)=>a+r.p.profit!,0):null)} detail={`${realized.length} orders with complete costs · before unallocated overhead/tax`} icon={TrendingUp}/>
  </div>
  <section className="admin-card p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="admin-eyebrow">Commission mix · loaded orders</p><h2 className="mt-1 text-lg font-bold">Commission opportunity by cart tier</h2><p className={`text-xs mt-1 ${MUTED}`}>{eligible.length} qualifying active orders · {active.length-eligible.length} below minimum or missing goods value</p></div><div><p className="admin-eyebrow">Target commission</p><strong className="text-2xl">{money(targetTotal)}</strong></div></div><div className="mt-4 grid gap-3 sm:grid-cols-3">{buckets.map(({rate,orders})=>{const total=orders.reduce((a,r)=>a+r.p.expected!.commission,0);return <div key={rate} className="min-w-0"><div className="flex justify-between text-xs gap-2"><span className="font-semibold">{rate}% · {orders.length} orders</span><span>{money(total)}</span></div><div className="mt-2 h-2 rounded-full bg-orange-500/10" aria-hidden><div className="h-full rounded-full bg-orange-500" style={{width:targetTotal?total/targetTotal*100+"%":"0%"}}/></div></div>})}</div></section>
  <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
   <section className="admin-card p-5"><p className="admin-eyebrow">Target commission policy · merchandise only</p><h2 className="mt-2 text-lg font-bold">Three cart tiers</h2><div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">{[["$150–$500","8%"],[">$500–$2,000","6%"],[">$2,000","5%"]].map(([label,rate])=><div key={label} className="rounded-xl border border-orange-500/25 bg-orange-500/5 p-3"><p className="text-2xl font-bold text-orange-600 dark:text-orange-300">{rate}</p><p className="mt-1 text-xs">{label}</p></div>)}</div><p className={`mt-3 text-xs ${MUTED}`}>Minimum goods cart: $150 (enforced by the order backend). Freight and extras do not earn commission. Existing orders retain their booked fee; tier charging awaits the matching mobile release.</p></section>
   <section className="admin-card p-5"><p className="admin-eyebrow">What-if calculator</p><h2 className="mt-2 text-lg font-bold">Commission after expenses</h2><div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs">Merchandise (USD)<input inputMode="decimal" className={inputClass} value={scenario} onChange={e=>setScenario(e.target.value)}/></label><label className="text-xs">Unrecovered costs (USD)<input inputMode="decimal" className={inputClass} value={scenarioCost} placeholder="Not entered" onChange={e=>setScenarioCost(e.target.value)}/></label></div><p className="mt-3 text-xs text-[var(--admin-text-muted)]">The selected rate applies to the entire merchandise subtotal.</p><div className="mt-3 grid grid-cols-2 gap-2"><div><div className="admin-eyebrow">Commission</div><strong className="text-xl">{money(simulated?.commission??null)}</strong></div><div><div className="admin-eyebrow">After costs</div><strong className="text-xl">{money(simulated&&extra!==null?simulated.commission-extra:null)}</strong></div></div>{!simulated&&<p className="mt-2 text-xs text-red-600">Enter at least $150 in valid USD merchandise.</p>}</section>
  </div>
  {chosen&&<CostEditor key={chosen.id} order={chosen} record={byId.get(chosen.id)} close={()=>setSelected(null)} refresh={()=>setVersion(v=>v+1)}/>}
  <section className="admin-card p-4 sm:p-5"><div className="flex flex-wrap gap-3 justify-between"><div><p className="admin-eyebrow">Order ledger · USD</p><h2 className="mt-1 text-xl font-bold">Profit per order</h2><p className={`text-xs mt-1 ${MUTED}`}>Cancelled, failed and refunded orders are separated from active summaries.</p></div><button className="admin-btn-outline" disabled={!filtered.length} onClick={exportRows}><Download size={15}/> Export visible rows</button></div>
  <div className="mt-4 flex flex-col gap-2 sm:flex-row"><input aria-label="Search order reference" placeholder="Search order reference" className={inputClass} value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Filter orders" className={inputClass} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All orders</option><option value="missing">Missing costs</option><option value="realized">Delivered and fully paid</option><option value="excluded">Cancelled / refunded / failed</option></select></div>
  <div className="mt-4 space-y-2">{filtered.length===0?<p className={`py-8 text-center text-sm ${MUTED}`}>No matching orders.</p>:filtered.map(({o,p})=><article key={o.id} className="rounded-xl border border-[var(--admin-border)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><Link className="font-bold break-all text-orange-600 dark:text-orange-300" href={`/admin/orders/?open=${encodeURIComponent(o.id)}`}>{o.reference||o.id.slice(0,8)} <ArrowUpRight size={12} className="inline"/></Link><p className={`text-xs ${MUTED}`}>{o.status.replaceAll("_"," ")} · {o.payment_status||"payment unknown"} · {o.created_at.slice(0,10)}</p></div><button onClick={()=>{setSelected(o.id);setTimeout(()=>document.querySelector('[aria-label="Order cost editor"]')?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"start"}),50);}} className="admin-btn-outline min-h-11">{byId.has(o.id)?"Edit costs":"Add costs"}</button></div><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">{[["Goods",money(p.goods)],["Booked fee",money(p.fee)],["Target fee",p.expected?money(p.expected.commission):"Below minimum / unknown"],["Billed",money(p.total)],["Paid",money(p.paid)],["Cost",money(p.cost)],["Contribution",p.excluded?"Review separately":money(p.profit)]].map(([name,val])=><div key={name} className="min-w-0"><p className="admin-eyebrow">{name}</p><p className="break-words text-sm font-semibold tabular-nums">{val}</p></div>)}</div><p className={`mt-2 text-xs ${MUTED}`}>{p.excluded?"Excluded from active summaries.":p.missing?`${p.missing} cost inputs still unknown.`:p.realized?"Delivered, fully paid, costs recorded.":"Contribution is not realized cash yet."}</p>{p.expected&&p.fee!==null&&p.expected.commission!==p.fee&&<p className="mt-1 text-xs text-orange-700 dark:text-orange-300">Booked fee differs from target by {money(p.fee-p.expected.commission)}. Historical charge unchanged.</p>}</article>)}</div></section>
  </>}
 </div>;
}
