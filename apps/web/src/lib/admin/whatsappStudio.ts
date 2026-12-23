import { supabase } from "@/lib/supabase";
import { mayPublish } from "./landingStudio";
import { loadAdminPermissions } from "./permissions";
import { parseTemplates, type TemplateEdition } from "@/lib/whatsappPublished";
import { draftSchema, publishedSchema, WHATSAPP_KEY, type WhatsAppTemplates } from "@/lib/whatsappTemplates";

export async function publishTemplates(uid: string, live: TemplateEdition, draft: WhatsAppTemplates) {
  const value = publishedSchema.parse(draft);
  const perms = await loadAdminPermissions(true);
  const { data } = await supabase.auth.getSession();
  if (!mayPublish(perms) || !uid || uid !== data.session?.user?.id) {
    throw new Error("Couldn’t verify your publishing access. Sign in again and retry.");
  }
  // The database stamps updated_at. An insert collision or a zero-row update must never overwrite another publication.
  const table = supabase.from("whatsapp_templates");
  const write = live.timestamp
    ? table.update({ value }).eq("key", WHATSAPP_KEY).eq("updated_at", live.timestamp)
    : table.insert({ key: WHATSAPP_KEY, value });
  const result = await write.select("value,updated_at").abortSignal(AbortSignal.timeout(12000)).maybeSingle();
  if (result.error?.code === "23505" || (!result.error && !result.data)) {
    throw new Error("Templates changed or access was revoked. Reload and compare your draft before publishing.");
  }
  if (result.error || !result.data) throw new Error("Couldn’t confirm publication. Reload the published templates before retrying.");
  const edition = parseTemplates(result.data);
  if (JSON.stringify(value) !== JSON.stringify(edition.content) || live.timestamp === edition.timestamp) {
    throw new Error("The server returned a different version. Reload and check the published templates.");
  }
  return edition;
}

const localKey = (uid: string) => "chinasuuq.whatsapp.v1." + uid;

export function loadMessageDraft(uid: string): TemplateEdition | null {
  if (!uid) return null;
  try {
    const value = JSON.parse(localStorage.getItem(localKey(uid)) || "null");
    const parsed = draftSchema.safeParse(value?.content);
    if (parsed.success && (value.timestamp === null || typeof value.timestamp === "string")) {
      return { content: parsed.data, timestamp: value.timestamp };
    }
  } catch { /* The browser may disallow local storage. */ }
  return null;
}

export function saveMessageDraft(uid: string, draft: TemplateEdition | null) {
  if (!uid) return false;
  try {
    if (draft) localStorage.setItem(localKey(uid), JSON.stringify(draft));
    else localStorage.removeItem(localKey(uid));
    return true;
  } catch { return false; }
}
