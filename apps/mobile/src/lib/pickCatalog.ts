import type { SomaliaPick } from "./somaliaPicks";

const words = (value: string) => value.toLowerCase()
  .replace(/[’']s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const categoryName = (text: string) => text.replace(/ (?:and|iyo) /g, " ");

// Shop terms are directional. Shoes include sandals, while a shopper
// asking specifically for sneakers should never get sandals.
const terms = new Map<string, string>();
for (const group of [
  ["shoe", "footwear", "kabo", "kabaha"],
  ["bag", "boorso", "boorsada", "boorsooyin", "boorsooyinka", "shandad", "shandado", "shandadaha"],
  ["sneaker", "trainer"], ["phone", "taleefan", "taleefanka", "telefoon"],
  ["watch", "saacad", "saacadda"], ["baby", "dhallaan", "dhallaanka"],
  ["car", "gaari", "gaariga", "baabuur"], ["sport", "isboorti", "isboortiga"],
]) for (const groupWord of group) terms.set(groupWord, group[0]);
const broader = new Map<string, string>();
for (const word of ["sneaker", "sandal", "slipper", "loafer", "boot", "heel"]) broader.set(word, "shoe");
for (const word of ["backpack", "handbag", "duffel", "holdall", "rucksack", "tote"]) broader.set(word, "bag");

function term(word: string) {
  let normalized = word;
  if (/[a-z]{2,}ies$/.test(word)) normalized = word.slice(0, -3) + "y";
  else if (/(?:ches|shes|xes|sses)$/.test(word)) normalized = word.slice(0, -2);
  else if (/^[a-z]{3,}s$/.test(word) && !/(?:ss|us|is)$/.test(word)) normalized = word.slice(0, -1);
  return terms.get(normalized) ?? normalized;
}

type SearchFields = {
  titles: (string | undefined | null)[];
  categories: (string | undefined | null)[];
  descriptions?: (string | undefined | null)[];
};

// Build once per inventory snapshot. Category names match as complete phrases
// so "Shoes & Bags" opens the shelf, but "shoes" cannot match a handbag.
export function indexCatalogue<T>(items: readonly T[], describe: (item: T) => SearchFields) {
  const entries = items.map(item => {
    const fields = describe(item);
    const titles = fields.titles.map(text => words(text ?? "")).filter(Boolean);
    const categories = fields.categories.map(text => categoryName(words(text ?? ""))).filter(Boolean);
    // Some older mixed shelves have the abbreviated Somali label "Kabo".
    const mixed = categories.includes("shoes bags") || categories.includes("kabaha boorsooyinka");
    const titleWords = new Set(titles.flatMap(text => text.split(" ").map(term)));
    const related = new Set<string>();
    for (const word of titleWords) {
      const parent = broader.get(word);
      if (parent) related.add(parent);
    }
    // Untranslated inventory can still answer common Somali and English queries.
    if (titles.some(title => /运动鞋|跑鞋|鞋子|女鞋|男鞋|凉鞋|拖鞋|皮鞋|童鞋|靴子|球鞋/.test(title))) related.add("shoe");
    if (titles.some(title => /手提包|双肩包|背包|手袋|女包|男包|书包|旅行包|挎包|单肩包/.test(title))) related.add("bag");
    // Editorial descriptions end with ordering instructions. Exclude incidental
    // terms like "charger" in a drill's order instructions.
    const descriptions = (fields.descriptions ?? []).map(text => text?.split(".")[0]).join(" ");
    const details = new Set(words(descriptions).split(" ").map(term));
    return { item, titles, categories, titleWords, related, details, mixed };
  });

  function search(query: string, relevance = true): T[] {
    const phrase = words(query);
    if (!phrase) return query.trim() ? [] : items.slice();
    const tokens = phrase.split(" ").map(term);
    const category = categoryName(phrase);
    const results: { item: T; score: number }[] = [];
    for (const row of entries) {
      let score = 0;
      for (const token of tokens) {
        if (row.titleWords.has(token)) score += 5;
        else if (row.related.has(token)) score += 4;
        else if (token.length >= 3 && !terms.has(token) && row.titles.some(title => title.startsWith(token) || title.includes(" " + token))) score += 3;
        else if (/[\u3400-\u9fff]/.test(token) && row.titles.some(title => title.includes(token))) score += 3;
        else if (row.details.has(token)) score += 2;
        else { score = 0; break; }
      }
      if (row.titles.includes(phrase)) score += 5;
      if (!score && row.categories.includes(category) && !(row.mixed && tokens.length === 1)) score = 1;
      if (score) results.push({ item: row.item, score });
    }
    if (relevance) results.sort((a, b) => b.score - a.score);
    return results.map(row => row.item);
  }
  return { search };
}

export function indexPicks(items: readonly SomaliaPick[]) {
  const byId = new Map(items.map(p => [p.id, p]));
  const index = indexCatalogue(items, p => ({
    titles: [p.title, p.titleSo],
    categories: [p.category, p.categorySo, p.slug],
    descriptions: [p.description, p.descriptionSo],
  }));
  const categories = [...new Map(items.map(p => [p.slug, {
    id: p.slug, nameEn: p.category, nameSo: p.categorySo,
  }])).values()];
  function search(query: string, category = "all") {
    const matches = index.search(query);
    return category === "all" ? matches : matches.filter(p => p.slug === category);
  }
  return { byId, categories, search };
}

// Older storefronts recognize only "url" for pre-filling a request. Include
// the description as well as the stable id for stores with the photo catalog.
export function quoteUrl(site: string, text: string, quantity: number, pickId?: string) {
  const qty = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1;
  return site + "/quote/?url=" + encodeURIComponent(text) + "&qty=" + qty +
    (pickId ? "&product=" + encodeURIComponent(pickId) : "");
}

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

// Editorial picks aren't inventory rows. Keep them out of the favorites FK,
// order RPCs and sales telemetry. Serialize writes to protect rapid taps.
export function savedPickList(storage: Storage, key: string, valid: (id: string) => boolean) {
  const listeners = new Set<() => void>();
  let ids: readonly string[] = [];
  let ready = false;
  let pending: Promise<void> = Promise.resolve();
  const notify = () => listeners.forEach(listener => listener());

  function update(change?: string) {
    const operation = pending.then(async () => {
      if (!ready) {
        const raw = await storage.getItem(key);
        let list: unknown;
        try { list = JSON.parse(raw ?? "[]"); } catch { list = []; }
        ids = Array.isArray(list) ? [...new Set(list.filter(id => typeof id === "string" && valid(id)))] : [];
        ready = true;
        notify();
      }
      if (!change || !valid(change)) return;
      const next = ids.includes(change) ? ids.filter(id => id !== change) : [change, ...ids];
      await storage.setItem(key, JSON.stringify(next));
      ids = next;
      notify();
    });
    pending = operation.catch(() => {});
    return operation;
  }

  return {
    read: () => ids,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!ready) void update().catch(() => {});
      return () => { listeners.delete(listener); };
    },
    toggle: (id: string) => update(id),
  };
}
