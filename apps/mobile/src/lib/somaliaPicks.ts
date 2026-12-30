import entries from "./picksData.json";
import { pickImages } from "./pickImages";

// Editorial suggestions carry no stock, price, minimum order or sales claim.
export const SOMALIA_PICKS = entries.map(({ id, slug, category, categorySo, title, titleSo, description, descriptionSo }) => ({
  id, slug, category, categorySo, title, titleSo, description, descriptionSo,
  image: pickImages[id],
}));

export type SomaliaPick = (typeof SOMALIA_PICKS)[number];

const titles = new Map<string, SomaliaPick>();
const artwork = new Map<string, SomaliaPick>();
const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
for (const [i, pick] of SOMALIA_PICKS.entries()) {
  artwork.set(pick.id.slice(5), pick);
  for (const title of [pick.title, pick.titleSo, entries[i].alias]) {
    if (title) titles.set(key(title), pick);
  }
}

// Accept only the exact local or published asset path. A supplier URL on any
// other host stays a supplier URL even if it happens to use the same filename.
function publishedPick(uri: string) {
  const match = /^(?:https?:\/\/(?:www\.)?chinasuuq\.com)?\/images\/picks\/([a-z0-9_-]+)\.webp(?:[?#].*)?$/i.exec(uri);
  return match ? artwork.get(match[1].toLowerCase()) : undefined;
}

function byTitle(title?: string | null) {
  return typeof title === "string" ? titles.get(key(title)) : undefined;
}

export function illustrationFor(title?: string | null) {
  return byTitle(title)?.image;
}

export type ListingMedia = {
  attributes?: Record<string, string>;
  images?: readonly string[] | null;
  title_english?: string | null;
  title_somali?: string | null;
  title_original?: string | null;
};

// Keep bundled references out of the supplier gallery and zoom viewer. This
// also works offline after staff rename a product drafted from an illustration.
export function listingMedia(item: ListingMedia, extraUri?: string | null, extraTitle?: string) {
  const photos: string[] = [];
  let pick: SomaliaPick | undefined;
  for (const raw of [...(Array.isArray(item.images) ? item.images : []), extraUri]) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const uri = raw.trim();
    const bundled = publishedPick(uri);
    if (bundled) pick ??= bundled;
    else if (!photos.includes(uri)) photos.push(uri);
  }
  if (item.attributes?.chinasuuq_origin === "market-search") return { photos, pick: undefined };
  pick ??= byTitle(item.title_english) ?? byTitle(item.title_somali) ?? byTitle(item.title_original) ?? byTitle(extraTitle);
  return { photos, pick };
}
