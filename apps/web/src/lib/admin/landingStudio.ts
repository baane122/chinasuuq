import { defaultLanding, LANDING_KEY, landingSchema, type LandingContent } from "@/lib/landingContent";
import { supabase } from "@/lib/supabase";
import { loadAdminPermissions, type AdminPermissions } from "./permissions";

export type Edition = { content: LandingContent; timestamp: string | null };
export const originalEdition: Edition = { content: defaultLanding, timestamp: null };

export function mayPublish(perms: AdminPermissions) {
  return !perms.loading && (perms.isSuperAdmin ||
    (perms.configured && !perms.checksFailed && perms.grants.has("manage_roles")));
}

function edition(row: {value: unknown; updated_at: unknown}): Edition {
  const result = landingSchema.safeParse(row.value);
  if (!result.success || typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) {
    throw new Error("The saved page uses an unfamiliar format. Publishing is paused to protect the existing version.");
  }
  return { content: result.data, timestamp: row.updated_at };
}

export async function fetchEdition(): Promise<Edition> {
  const { data, error } = await supabase.from("landing_page").select("value,updated_at").eq("key", LANDING_KEY).maybeSingle();
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") {
      throw new Error("The landing page database is awaiting setup. You can work on a local draft and preview it.");
    }
    throw new Error("Couldn’t verify the published page. Check your connection and retry before publishing.");
  }
  return data ? edition(data) : originalEdition;
}

export async function publishEdition(uid: string, current: Edition, draft: LandingContent): Promise<Edition> {
  const parsed = landingSchema.parse(draft);
  const permissions = await loadAdminPermissions(true);
  const session = await supabase.auth.getSession();
  if (!mayPublish(permissions) || !uid || uid !== session.data.session?.user?.id) {
    throw new Error("We couldn’t verify your publishing access. Sign in again and retry.");
  }
  // Never upsert: an empty initial read must not overwrite another editor's first publication.
  const body = { value: parsed, updated_at: new Date().toISOString() };
  const table = supabase.from("landing_page");
  const write = current.timestamp
    ? table.update(body).eq("key", LANDING_KEY).eq("updated_at", current.timestamp)
    : table.insert({ key: LANDING_KEY, ...body });
  const { data, error } = await write.select("value,updated_at").maybeSingle();
  if (error?.code === "23505" || (!error && !data)) {
    throw new Error("The website changed or access was revoked. Reload the published page to review it before trying again.");
  }
  if (error || !data) throw new Error("Publication couldn’t be confirmed. Reload the published page before retrying.");
  const result = edition(data);
  if (JSON.stringify(result.content) !== JSON.stringify(parsed)) {
    throw new Error("The server returned different content. Reload the published page to check it.");
  }
  return result;
}

// A draft is private to this browser profile and account. No unpublished copy is sent to public storage.
const keyFor = (uid: string, slot: "draft" | "previous") => "chinasuuq.landing.v1." + uid + "." + slot;
export function readLocal(uid: string, slot: "draft" | "previous"): Edition | null {
  if (!uid) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(uid, slot)) || "null");
    const parsed = landingSchema.safeParse(saved?.content);
    if (!parsed.success || !(saved.timestamp === null || typeof saved.timestamp === "string")) return null;
    return { content: parsed.data, timestamp: saved.timestamp };
  } catch { return null; }
}

export function saveLocal(uid: string, slot: "draft" | "previous", item: Edition | null): boolean {
  if (!uid) return false;
  try {
    if (item) localStorage.setItem(keyFor(uid, slot), JSON.stringify(item));
    else localStorage.removeItem(keyFor(uid, slot));
    return true;
  } catch { return false; }
}
