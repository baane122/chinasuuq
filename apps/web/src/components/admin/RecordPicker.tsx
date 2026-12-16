"use client";

import { useEffect, useId, useState } from "react";
import { Search, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { sanitizeOrFilter } from "@/lib/admin/supabase-data";

type Kind = "order" | "customer";
type Option = { id: string; label: string; detail: string };

async function findRecords(kind: Kind, term: string, signal: AbortSignal): Promise<Option[]> {
  const customer = kind === "customer";
  const table = customer ? "profiles" : "admin_orders_view";
  const fields = customer ? ["full_name", "phone"] : ["reference", "customer_name", "customer_phone"];
  let query = supabase.from(table).select(["id", ...fields].join(",")).order("created_at", { ascending: false }).limit(10);
  if (customer) query = query.eq("role", "customer").eq("is_active", true);
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(term)) query = query.eq("id", term);
  else if (term) query = query.or(fields.map(key => key + ".ilike.%" + sanitizeOrFilter(term) + "%").join(","));
  const { data, error } = await query.abortSignal(signal);
  if (error) throw new Error(error.message);
  return ((data || []) as unknown as Record<string, string>[]).map(row => ({
    id: row.id, label: row[fields[0]] || row.id,
    detail: [...fields.slice(1).map(key => row[key]), row.id.slice(0, 8)].filter(Boolean).join(" · "),
  }));
}

export function RecordPicker({ kind, value, onChange, display, required = false }: {
  kind: Kind; value: string; onChange: (id: string) => void; display?: string; required?: boolean;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<Option>();
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<Option[]>();
  const [failed, setFailed] = useState(false);
  const label = kind === "customer" ? "Customer" : "Order";
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const results = await findRecords(kind, query.trim(), controller.signal);
        if (!controller.signal.aborted) setMatches(results);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [kind, open, query]);
  const search = (term: string) => {
    setMatches(undefined); setFailed(false); setQuery(term); setOpen(true);
  };
  return (
    <div className="record-picker" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (open && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } }}>
      <div className="form-caption">{label}{required ? " *" : " (optional)"}</div>
      {value ? (
        <div className="picked">
          <div><strong>{choice?.id === value ? choice.label : display || value}</strong>
            {choice?.id === value && <small>{choice.detail}</small>}</div>
          <button type="button" aria-label={"Clear " + kind} className="admin-icon-btn" onClick={() => {
            setChoice(undefined); onChange(""); setQuery(""); setOpen(false);
          }}><X size={16} /></button>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-60" />
            <input className="admin-input pl-10" type="search" value={query} aria-label={"Find " + kind}
              placeholder={kind === "customer" ? "Search name, phone or ID" : "Search reference, customer, phone or ID"}
              aria-controls={open ? id : undefined} autoComplete="off" onFocus={() => search(query)}
              onChange={e => search(e.target.value)} />
          </div>
          {open && <div id={id} className="record-options" aria-live="polite">
            {failed ? <button type="button" onClick={() => { setOpen(false); setQuery(""); }}>Search unavailable. Close and retry</button>
              : !matches ? <p>Searching…</p> : !matches.length ? <p>No matches found</p> : matches.map(item => (
                <button key={item.id} type="button" onMouseDown={e => e.preventDefault()}
                  onClick={() => { setChoice(item); onChange(item.id); setOpen(false); }}>
                  <strong>{item.label}</strong><small>{item.detail}</small>
                </button>
              ))}
          </div>}
        </>
      )}
    </div>
  );
}
