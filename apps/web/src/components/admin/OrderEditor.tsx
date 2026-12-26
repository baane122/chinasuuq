"use client";

import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FeePreview } from "./FeePreview";
import { RecordPicker } from "./RecordPicker";
import { SidePanel } from "./ui";
import { supabase } from "@/lib/supabase";
import { formatUSD } from "@/lib/utils";
import { type AdminOrderRow, updateOrder } from "@/lib/admin/supabase-data";
import { type EntryLine, orderAmounts } from "@/lib/admin/order-entry";

function blank(key: number): EntryLine {
  return { key, name: "", qty: "1", price: "" };
}

export function OrderEditor({ existing, close, saved }: {
  existing?: AdminOrderRow; close: () => void; saved: (ref: string) => void;
}) {
  const [customer, setCustomer] = useState("");
  const [city, setCity] = useState(existing?.city ?? "");
  const [address, setAddress] = useState(existing?.address ?? existing?.delivery_address ?? "");
  const [method, setMethod] = useState(existing?.shipping_method || "sea");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [freight, setFreight] = useState("");
  const [fee, setFee] = useState("");
  const [lines, setLines] = useState([blank(0)]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reference = useRef("");
  const sequence = useRef(1);
  const change = (key: number, patch: Partial<EntryLine>) => setLines(current =>
    current.map(line => line.key === key ? { ...line, ...patch } : line));
  let preview;
  try { preview = orderAmounts(lines, freight, fee); } catch { /* incomplete draft */ }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!existing && !customer) throw new Error("Select a customer for this order.");
      if (!city.trim()) throw new Error("Enter a destination city.");
      const delivery = {
        delivery_address: address.trim() || null, destination_city: city.trim(),
        shipping_method: method, notes: notes.trim() || null,
      };
      if (existing) {
        const result = await updateOrder(existing.id, delivery);
        if (!result.ok) throw new Error(result.error);
        saved(existing.reference || existing.order_number || "Order");
      } else {
        const amounts = orderAmounts(lines, freight, fee);
        // Reuse the unique reference if the response is lost. The order_items
        // sync trigger expands items in the same database transaction.
        reference.current ||= "CS-" + crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
        const { data, error } = await supabase.from("orders").insert({
          reference: reference.current, user_id: customer, ...delivery, ...amounts,
        }).select("id, reference").single();
        if (error) throw new Error(error.code === "23505"
          ? "Check orders for " + reference.current + " before retrying." : error.message);
        if (!data?.id || data.reference !== reference.current) throw new Error("Could not confirm " + reference.current + ". Check orders before retrying.");
        saved(data.reference);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the order.");
      setBusy(false);
    }
  }
  return (
    <SidePanel open onClose={() => { if (!busy) close(); }} width="max-w-xl"
      title={existing ? "Edit delivery" : "New order"}
      subtitle={existing ? existing.reference ?? existing.order_number ?? undefined : "Pending order · USD"}
      footer={<>
        {error && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          {!existing && <strong>{preview ? formatUSD(preview.total_usd) : "—"}</strong>}
          <button type="button" disabled={busy} onClick={close} className="admin-btn-ghost ml-auto">Cancel</button>
          <button type="button" disabled={busy} onClick={save} className="admin-btn-primary">
            {busy ? "Saving…" : existing ? "Save changes" : "Create order"}
          </button>
        </div>
      </>}>
      <fieldset className="entry-form" disabled={busy}>
        {!existing && <>
          <RecordPicker kind="customer" value={customer} onChange={setCustomer} required />
          <section>
            <h3>Order items</h3>
            {lines.map((line, i) => <div className="entry-row" key={line.key}>
              <label>Product {i + 1}<input value={line.name} onChange={e => change(line.key, { name: e.target.value })} /></label>
              <label>Qty<input inputMode="numeric" value={line.qty} onChange={e => change(line.key, { qty: e.target.value })} /></label>
              <label>Unit price<input inputMode="decimal" placeholder="0.00" value={line.price} onChange={e => change(line.key, { price: e.target.value })} /></label>
              <button type="button" aria-label={"Remove item " + (i+1)} className="admin-icon-btn" disabled={lines.length === 1}
                onClick={() => setLines(lines.filter(l => l.key !== line.key))}><Trash2 size={16}/></button>
            </div>)}
            <button type="button" className="admin-btn-outline" onClick={() => setLines([...lines, blank(sequence.current++)])}><Plus size={14}/> Add item</button>
          </section>
          <div className="grid grid-cols-2 gap-3">
            <label>Shipping estimate<input inputMode="decimal" placeholder="0.00" value={freight} onChange={e => setFreight(e.target.value)} /></label>
            <label>Service fee<input inputMode="decimal" placeholder="Auto" value={fee} onChange={e => setFee(e.target.value)} /></label>
          </div>
          {preview && <FeePreview goods={preview.subtotal_usd} manual={fee} reset={() => setFee("")} />}
        </>}
        <div className="grid grid-cols-2 gap-3">
          <label>Shipping method<select value={method} onChange={e => setMethod(e.target.value)}>
            <option value="sea">Sea</option><option value="air">Air</option><option value="land">Land</option>
          </select></label>
          <label>Destination city *<input value={city} onChange={e => setCity(e.target.value)} /></label>
        </div>
        <label>Delivery address<input value={address} onChange={e => setAddress(e.target.value)} /></label>
        <label>Order notes<textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      </fieldset>
    </SidePanel>
  );
}
