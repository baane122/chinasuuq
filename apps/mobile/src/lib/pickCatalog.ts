import type { SomaliaPick } from "./somaliaPicks";

const words = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]+/g, " ").trim();

export function indexPicks(items: readonly SomaliaPick[]) {
  const byId = new Map(items.map(p => [p.id, p]));
  const entries = items.map(p => ({
    item: p,
    text: words([p.title, p.titleSo, p.category, p.categorySo, p.slug, p.description, p.descriptionSo].join(" ")),
  }));
  const categories = [...new Map(items.map(p => [p.slug, {
    id: p.slug, nameEn: p.category, nameSo: p.categorySo,
  }])).values()];
  function search(query: string, category = "all") {
    const tokens = words(query).split(" ").filter(Boolean);
    return entries
      .filter(({ item, text }) => (category === "all" || category === item.slug) &&
        tokens.every(token => text.includes(token)))
      .map(({ item }) => item);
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
