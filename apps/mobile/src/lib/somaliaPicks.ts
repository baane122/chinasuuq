import entries from "./picksData.json";
import { pickImages } from "./pickImages";

// Editorial suggestions carry no stock, price, minimum order or sales claim.
export const SOMALIA_PICKS = entries.map(({ id, slug, category, categorySo, title, titleSo, description, descriptionSo }) => ({
  id, slug, category, categorySo, title, titleSo, description, descriptionSo,
  image: pickImages[id],
}));

export type SomaliaPick = (typeof SOMALIA_PICKS)[number];

const illustrations = new Map<string, SomaliaPick["image"]>();
for (const [i, pick] of SOMALIA_PICKS.entries()) {
  for (const title of [pick.title, pick.titleSo, entries[i].alias]) {
    if (title) illustrations.set(title.toLowerCase(), pick.image);
  }
}

// Exact matches only. Never persist an illustration into a supplier photo field.
export function illustrationFor(title: string | null | undefined) {
  return illustrations.get(title?.trim().toLowerCase() ?? "");
}
