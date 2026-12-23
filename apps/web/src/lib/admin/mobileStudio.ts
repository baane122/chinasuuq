import { supabase } from "@/lib/supabase";
import { mayPublish } from "./landingStudio";
import { loadAdminPermissions } from "./permissions";
import { mobileHomeSchema, defaultHome, type MobileHome } from "./mobileContent";

const KEY = "home_v1";
const BUCKET = "mobile-banners";
export type Publication = { home: MobileHome; stamp: string | null };
export const original: Publication = { home: defaultHome, stamp: null };

function decode(row: { value: unknown; updated_at: string }): Publication {
  const parsed = mobileHomeSchema.safeParse(row.value);
  if (!parsed.success || !row.updated_at || !Number.isFinite(Date.parse(row.updated_at)))
    throw Error("The saved banners have an unfamiliar format. Publishing paused to protect your home page.");
  return { home: parsed.data, stamp: row.updated_at };
}

export async function readHome(): Promise<Publication> {
  const { data, error } = await supabase.from("mobile_home").select("value,updated_at").eq("key", KEY).maybeSingle();
  if (error) throw Error("Couldn’t check the published banners. Please retry.");
  return data ? decode(data) : original;
}

async function requirePublisher(uid: string) {
  const permissions = await loadAdminPermissions(true);
  if (!uid || !mayPublish(permissions) || (await supabase.auth.getSession()).data.session?.user.id !== uid)
    throw Error("Your publishing access could not be verified. Sign in again.");
}

export async function publishHome(uid: string, stamp: string | null, next: MobileHome) {
  const value = mobileHomeSchema.parse(next);
  await requirePublisher(uid);
  const target = supabase.from("mobile_home");
  const write = stamp ? target.update({ value }).eq("key",KEY).eq("updated_at",stamp)
    : target.insert({ key: KEY, value });
  const { data, error } = await write.select("value,updated_at").maybeSingle();
  if (error?.code === "23505" || (!data && !error))
    throw Error("The published banners changed or your access expired. Reload to review the current version.");
  if (!data || error) throw Error("Couldn’t confirm publication. Reload to check the current version.");
  const saved = decode(data);
  if (JSON.stringify(saved.home) !== JSON.stringify(value)) throw Error("The saved banners differ from this draft. Reload to review.");
  return saved;
}

export async function uploadPhoto(uid: string, file: File) {
  if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw Error("Choose a JPEG, PNG or WebP up to 12 MB.");
  await requirePublisher(uid);
  const bitmap = await createImageBitmap(file).catch(() => { throw Error("The image could not be opened. Try another photo."); });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(side, 960);
  const context = canvas.getContext("2d");
  try {
    if (!context || side < 240) throw Error("Choose a photo at least 240 pixels across.");
    context.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .86));
  if (!blob || blob.type !== "image/webp" || blob.size > 1048576) throw Error("Choose a smaller photo or use a browser with WebP support.");
  const path = crypto.randomUUID() + ".webp";
  const bucket = supabase.storage.from(BUCKET);
  const { error } = await bucket.upload(path, blob, { contentType: "image/webp", upsert: false });
  if (error) throw Error("The photo couldn’t be uploaded. Check your access and connection.");
  return bucket.getPublicUrl(path).data.publicUrl;
}

const localKey = (uid: string, name: string) => "chinasuuq.home.v1." + uid + "." + name;
export function remember(uid: string, slot: "draft" | "previous", entry: Publication | null) {
  if (!uid) return false;
  try {
    if (entry) localStorage.setItem(localKey(uid,slot), JSON.stringify(entry));
    else localStorage.removeItem(localKey(uid,slot));
    return true;
  } catch { return false; }
}
export function recall(uid: string, slot: "draft" | "previous"): Publication | null {
  if (!uid) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(localKey(uid,slot)) || "null");
    const result = mobileHomeSchema.safeParse(saved?.home);
    if (result.success && (saved.stamp === null || typeof saved.stamp === "string"))
      return { home: result.data, stamp: saved.stamp };
  } catch { /* Private browsing can disable local storage. */ }
  return null;
}
