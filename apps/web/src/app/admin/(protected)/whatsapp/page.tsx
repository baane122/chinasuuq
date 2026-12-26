"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import {
  Check, CircleAlert, CornerDownRight, Headphones, LockKeyhole, MessageCircle, Package,
  RefreshCw, RotateCcw, Send, ShoppingBag, ShoppingBasket, Upload,
} from "lucide-react";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { PageHeader } from "@/components/admin/ui";
import { mayPublish } from "@/lib/admin/landingStudio";
import { useAdminPermissions } from "@/lib/admin/permissions";
import { loadMessageDraft, publishTemplates, saveMessageDraft } from "@/lib/admin/whatsappStudio";
import { tier } from "@/lib/admin/order-profit";
import { formatUSD } from "@/lib/utils";
import { androidDownload } from "@/lib/androidDownload";
import { supabase } from "@/lib/supabase";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import {
  defaults, fillMessage, MAX_MESSAGE, messageIssue, messageKinds, statusText, variables,
  type Language, type MessageKind, type WhatsAppTemplates,
} from "@/lib/whatsappTemplates";
import { fetchTemplates, originalTemplates, type TemplateEdition } from "@/lib/whatsappPublished";
import s from "./editor.module.css";

const labels = {
  basket: { name: "Basket", Icon: ShoppingBasket, detail: "Mobile basket review" },
  product: { name: "Product", Icon: ShoppingBag, detail: "Product enquiries on mobile and web" },
  support: { name: "Support", Icon: Headphones, detail: "Customer help on mobile and web" },
  order: { name: "Order update", Icon: Package, detail: "Staff replies from the Orders panel" },
};
const languages = ["en", "so"] as const;
const languageNames = { en: "English", so: "Soomaali" };
const variants = messageKinds.flatMap(kind => languages.map(lang => ({ kind, lang })));
const same = (a: WhatsAppTemplates, b: WhatsAppTemplates) => variants.every(({ kind, lang }) => a[kind][lang] === b[kind][lang]);

// Fixed public catalogue examples. Message drafts and customer records never supply a URL.
const examples = [
  { image: "solar-lights", en: "Solar garden lights", so: "Nalalka beerta ee qorraxda", qty: 20, cents: 11515 },
  { image: "utensils", en: "Silicone utensil set", so: "Qalabka jikada ee silikoonka", qty: 16, cents: 13333 },
  { image: "earbuds", en: "Wireless Earbuds Pro", so: "Sameecadaha bilaa fiilada ah", qty: 2, cents: 2697 },
];
const goods = examples.reduce((sum, item) => sum + item.cents, 0);
const pieces = examples.reduce((sum, item) => sum + item.qty, 0);
const fee = tier(goods)!;
const currency = (cents: number) => formatUSD(cents / 100);
const beforeFreight = currency(goods + fee.commission);

function PhotoSample({ lang, basket }: { lang: Language; basket: boolean }) {
  const so = lang === "so";
  return (
    <figure className={s.photo} lang={lang} aria-label={basket ? "Basket photo example" : "Product photo example"}>
      <figcaption>
        <Image src="/apple-touch-icon.png" width={34} height={34} alt="" />
        <div>
          <strong>China<span>Suuq</span></strong>
          <small>{basket ? so ? "Codsi qiime" : "Quote request" : so ? "Alaab" : "Product enquiry"}</small>
        </div>
        {basket && <b>{pieces} {so ? "xabbo" : "pcs"}</b>}
      </figcaption>
      {(basket ? examples : examples.slice(0, 1)).map(item =>
        <div className={s.sampleLine} key={item.image}>
          <Image src={"/images/picks/" + item.image + ".webp"} alt="" width={58} height={58} />
          <div>
            <strong>{item[lang]}</strong>
            {basket && <small>{so ? "Tirada" : "Qty"} · {item.qty}</small>}
          </div>
          {basket && <b>{currency(item.cents)}</b>}
        </div>
      )}
      {basket && <dl className={s.totals}>
        <div><dt>{so ? "Alaabta" : "Goods"}</dt><dd>{currency(goods)}</dd></div>
        <div><dt>{so ? "Khidmadda" : "Service fee"} · {fee.rate}%</dt><dd>{currency(fee.commission)}</dd></div>
        <div><dt>{so ? "Rarista ka hor" : "Before freight"}</dt><dd>{beforeFreight}</dd></div>
      </dl>}
    </figure>
  );
}

function Preview({ text, lang, kind }: { text: string; lang: Language; kind: MessageKind }) {
  const so = lang === "so";
  const showPhoto = kind === "basket" || kind === "product";
  const rendered = fillMessage(text, {
    items: examples.map(item => `${item.qty} × ${item[lang]} — ${currency(item.cents)}`).join("\n"),
    product: examples[0][lang],
    total: beforeFreight, reference: "CS-1024", status: statusText("shipped", lang),
  });
  return (
    <section className={"admin-card " + s.preview} aria-label="Message preview">
      <div className={s.line}><h2>Message preview</h2><span>Sample data</span></div>
      <div className={s.chat}>
        <div className={s.recipient}>
          <span><MessageCircle size={19} aria-hidden /></span>
          <div><strong>{kind === "order" ? "Sample customer" : "ChinaSuuq"}</strong>
            <small>{languageNames[lang]} · {labels[kind].name}</small></div>
        </div>
        {showPhoto && <PhotoSample lang={lang} basket={kind === "basket"} />}
        <div className={s.bubble} lang={lang}>
          {rendered || <em>{so ? "Qor farriin…" : "Write a message…"}</em>}
        </div>
      </div>
      <p><Send size={15} aria-hidden />{showPhoto
        ? "The template controls the text. The sender chooses whether to share a picture separately in WhatsApp."
        : "The sender reviews the message and chooses when to send it in WhatsApp."}</p>
    </section>
  );
}

export default function WhatsAppEditor() {
  const permissions = useAdminPermissions();
  const [uid, setUid] = useState("");
  const [kind, setKind] = useState<MessageKind>("basket");
  const [lang, setLang] = useState<Language>("en");
  const [live, setLive] = useState(originalTemplates);
  const [draft, setDraft] = useState(defaults);
  const [saved, setSaved] = useState<TemplateEdition | null>(null);
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reload, setReload] = useState(0);
  const lock = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const canEdit = !!uid && mayPublish(permissions);
  const editing = canEdit && !saving && !busy && !saved;
  const changed = variants.filter(({kind: k, lang: l}) => draft[k][l] !== live.content[k][l]);
  const invalid = variants.find(({ kind: k, lang: l }) => messageIssue(k, draft[k][l]));
  const canPublish = editing && !problem && !!changed.length && !invalid;
  const text = draft[kind][lang];
  const issue = messageIssue(kind, text);

  useLoaderEffect(async ({ cancelled }) => {
    setBusy(true);
    setNotice("");
    let id = "";
    try {
      const session = await supabase.auth.getSession();
      if (cancelled()) return;
      id = session.data.session?.user.id || "";
      setUid(id);
      const current = await fetchTemplates();
      if (cancelled()) return;
      const localDraft = loadMessageDraft(id);
      setLive(current);
      setDraft(current.content);
      setProblem("");
      setLocal(false);
      setSaved(localDraft && !same(localDraft.content, current.content) ? localDraft : null);
    } catch (error) {
      if (cancelled()) return;
      setProblem(error instanceof Error ? error.message : "Couldn’t check the published templates.");
      if (!reload) setSaved(loadMessageDraft(id));
    } finally {
      if (!cancelled()) setBusy(false);
    }
  }, [reload]);

  function update(next: WhatsAppTemplates) {
    if (!canEdit || busy || saving) return;
    setNotice("");
    setSaved(null);
    setDraft(next);
    const item = same(next, live.content) ? null : { content: next, timestamp: live.timestamp };
    setLocal(saveMessageDraft(uid, item));
  }
  function edit(content: string) {
    if (!editing) return;
    update({ ...draft, [kind]: { ...draft[kind], [lang]: content } });
  }
  function insert(token: string) {
    const field = input.current;
    if (!field) return;
    const start = field.selectionStart;
    edit(text.slice(0, start) + token + text.slice(field.selectionEnd));
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + token.length, start + token.length);
    });
  }
  async function publish() {
    if (!confirm || !canPublish || lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      const next = await publishTemplates(uid, live, draft);
      setLive(next);
      setDraft(next.content);
      saveMessageDraft(uid, null);
      setLocal(false);
      setNotice("Templates published. No messages were sent.");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Couldn’t confirm publication. Reload and review your draft.");
    } finally {
      lock.current = false;
      setSaving(false);
      setConfirm(false);
    }
  }

  return (
    <div className={s.root}>
      <PageHeader title="WhatsApp templates" className="mb-0" subtitle={Number(androidDownload.build) < 7 ? "Web messages are enabled. Mobile templates need Android build 7 or newer." : "Edit customer and staff messages · Web and Android build 7+"}
        actions={<>
          <button type="button" className="admin-btn-outline" disabled={busy || saving || (!!changed.length && !local)}
            onClick={() => setReload(v => v + 1)}><RefreshCw size={15} aria-hidden />Reload</button>
          <button type="button" className="admin-btn-primary disabled:opacity-50" disabled={!canPublish}
            onClick={() => setConfirm(true)}><Upload size={15} aria-hidden />Publish changes</button>
        </>}
      />
      {problem && <p className={s.alert} role="alert"><CircleAlert size={16} aria-hidden />{problem}</p>}
      {notice && <p className={s.note} role="status"><Check size={16} aria-hidden />{notice}</p>}
      {!permissions.loading && !busy && !canEdit && (
        <div className={s.note} role="status"><LockKeyhole size={16} aria-hidden />
          {permissions.checksFailed ? "Couldn’t verify publishing access." : "Read only. An administrator can edit and publish these messages."}
          {permissions.checksFailed && <button type="button" onClick={permissions.reload}>Check again</button>}
        </div>
      )}
      {saved && canEdit && !busy && (
        <div className={s.note}>
          <span>{saved.timestamp === live.timestamp ? "A draft is saved on this device." : "The published version changed. Review your saved draft before replacing it."}</span>
          <button type="button" onClick={() => update(saved.content)}>Resume draft</button>
          <button type="button" onClick={() => update(live.content)}>Discard draft</button>
        </div>
      )}

      <div className={s.categories} role="group" aria-label="Message type">
        {messageKinds.map(k => {
          const { name, Icon } = labels[k];
          const hasChanges = changed.some(item => item.kind === k);
          return (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              <Icon size={18} aria-hidden />{name}
              {hasChanges && <i aria-label="Edited" />}
            </button>
          );
        })}
      </div>
      <div className={s.grid}>
        <section className={"admin-card " + s.form} aria-label="Message editor">
          <header className={s.line}>
            <div><h2>{labels[kind].name}</h2><p>{labels[kind].detail}</p></div>
            <div className="admin-segment" role="group" aria-label="Language">
              {languages.map(l => <button type="button" key={l} aria-pressed={lang === l}
                data-active={lang === l} onClick={() => setLang(l)}>{languageNames[l]}</button>)}
            </div>
          </header>
          <div className={s.line}>
            <label htmlFor="message-copy">Message</label>
            <span>{Array.from(text).length} / {MAX_MESSAGE}</span>
          </div>
          <textarea id="message-copy" lang={lang} ref={input} value={text} readOnly={!editing}
            aria-invalid={!!issue} aria-describedby={issue ? "message-problem" : undefined}
            onChange={event => edit(event.currentTarget.value)} />
          {issue && <p id="message-problem" role="alert">{issue}</p>}
          {!!variables[kind].length && <div className={s.tokens}>
            <span><CornerDownRight size={14} aria-hidden /> Insert</span>
            {variables[kind].map((name, index) => (
              <button key={name} type="button" disabled={!editing} onClick={() => insert("{" + name + "}")}>
                {"{" + name + "}"}{!index && <small>Required</small>}
              </button>
            ))}
          </div>}
          {kind === "basket" && <p className={s.hint}>{"{total}"} includes goods and the service fee before freight.</p>}
          <p className={s.hint}>Published templates are public. Keep personal information and payment details out of the text.</p>
          <div className={s.line}>
            <button type="button" className={s.restore} disabled={!editing || text === defaults[kind][lang]}
              onClick={() => edit(defaults[kind][lang])}><RotateCcw size={14} aria-hidden />Use default</button>
            <button type="button" className={s.restore} disabled={!editing || text === live.content[kind][lang]}
              onClick={() => edit(live.content[kind][lang])}>Undo edits</button>
          </div>
        </section>
        <Preview text={text} kind={kind} lang={lang} />
      </div>
      <footer className={s.line} aria-live="polite">
        <span>{busy ? "Loading templates…" : changed.length ? local ? "Draft saved on this device" : "Draft in memory only"
          : problem ? "Published version unavailable" : live.timestamp ? "Published " + new Date(live.timestamp).toLocaleString("en-US")
            : "Using built-in templates"}</span>
        {invalid ? <button type="button" onClick={() => { setKind(invalid.kind); setLang(invalid.lang); }}>
          Check {labels[invalid.kind].name} · {languageNames[invalid.lang]}
        </button> : !!changed.length && <span>{changed.length} {changed.length === 1 ? "message changed" : "messages changed"}</span>}
      </footer>
      <ConfirmDialog open={confirm} title="Publish WhatsApp templates?" loading={saving} danger={false}
        message={"The following messages will change for future conversations. No messages will be sent. " +
          changed.map(item => labels[item.kind].name + " (" + languageNames[item.lang] + ")").join(", ")}
        confirmText="Publish templates" onConfirm={publish} onCancel={() => setConfirm(false)} />
    </div>
  );
}
