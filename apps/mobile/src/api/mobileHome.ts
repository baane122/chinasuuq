import { z } from "zod";

const image = /^https:\/\/athkmrvsaijwgsyvwrbp\.supabase\.co\/storage\/v1\/object\/public\/mobile-banners\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.webp$/;
const text = (limit: number) => z.string().trim().min(1).refine((s) => [...s].length <= limit && !/[\u0000-\u001f\u007f]/.test(s));
const copy = z.object({ line1: text(22), line2: text(22), cta: text(20) }).strict();
const utc = z.string().datetime().refine((value) => Number.isFinite(Date.parse(value))).nullable();

const banner = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  enabled: z.boolean(),
  art: z.enum(["shopper", "recipient", "friends"]),
  image: z.string().regex(image).nullable(),
  tone: z.enum(["orange", "peach", "ink"]),
  action: z.enum(["search", "markets", "photo", "categories", "basket", "1688", "alibaba", "yiwugo", "chinagoods"]),
  en: copy,
  so: copy,
  startsAt: utc,
  endsAt: utc,
}).strict().refine(({ startsAt, endsAt }) => !startsAt || !endsAt || Date.parse(startsAt) < Date.parse(endsAt));

export const mobileHomeSchema = z.object({
  version: z.literal(1),
  rotationSeconds: z.number().int().min(3).max(15),
  autoplay: z.boolean(),
  slides: z.array(banner).min(1).max(6)
    .refine((slides) => slides.some((s) => s.enabled))
    .refine((slides) => new Set(slides.map((s) => s.id)).size === slides.length),
}).strict();

export type Banner = z.infer<typeof banner>;
export type MobileHome = z.infer<typeof mobileHomeSchema>;

const shared = { enabled: true, image: null, tone: "orange", startsAt: null, endsAt: null } as const;
export const defaultHome: MobileHome = {
  version: 1,
  rotationSeconds: 6,
  autoplay: true,
  slides: [
    {
      ...shared, id: "shopper", art: "shopper", action: "search",
      en: { line1: "From China", line2: "to {city}.", cta: "Shop now" },
      so: { line1: "Shiinaha", line2: "ilaa {city}.", cta: "Soo iibso" },
    },
    {
      ...shared, id: "recipient", art: "recipient", action: "markets",
      en: { line1: "Many stores.", line2: "Ship once.", cta: "All markets" },
      so: { line1: "Suuqyo badan.", line2: "Hal rar.", cta: "Suuqyada" },
    },
    {
      ...shared, id: "friends", art: "friends", action: "photo",
      en: { line1: "See it?", line2: "Snap it.", cta: "Find by photo" },
      so: { line1: "Ma aragtay?", line2: "Sawir ka qaad.", cta: "Sawir ku raadi" },
    },
  ],
};

export function bannerText(slide: Banner, so: boolean, city: string) {
  const { line1, line2, cta } = so ? slide.so : slide.en;
  return [line1, line2, cta].map((part) => part.split("{city}").join(city));
}

// Keep the entire schedule in the cache so future campaigns work offline too.
export function scheduledHome(home: MobileHome, now: number) {
  let nextChange = Infinity;
  const slides = home.slides.filter(({ enabled, startsAt, endsAt }) => {
    if (!enabled) return false;
    const start = startsAt ? Date.parse(startsAt) : -Infinity;
    const end = endsAt ? Date.parse(endsAt) : Infinity;
    if (start > now) nextChange = Math.min(nextChange, start);
    if (end > now) nextChange = Math.min(nextChange, end);
    return start <= now && now < end;
  });
  return { active: slides.length ? { ...home, slides } : defaultHome, nextChange };
}

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type Publication = { value: unknown; updated_at: string } | null;

export function createMobileHomeSource(storage: Storage, read: () => Promise<Publication>) {
  const key = "@chinasuuq:mobile_home:home_v1";
  let current: MobileHome | undefined;
  let inFlight: Promise<MobileHome> | undefined;

  async function cached() {
    if (!current) {
      try {
        const value = await storage.getItem(key);
        // A slow storage read must never replace a newer network response.
        if (value) current ??= mobileHomeSchema.parse(JSON.parse(value));
      } catch { /* A corrupt cache is equivalent to a first launch. */ }
    }
    return current ?? defaultHome;
  }

  async function load() {
    try {
      const row = await read();
      // Only an authoritative empty response resets a previous publication.
      const next = row === null ? defaultHome : mobileHomeSchema.parse(row.value);
      const serialized = JSON.stringify(next);
      if (serialized !== JSON.stringify(current)) {
        current = next;
        await storage.setItem(key, serialized);
      }
    } catch { /* A failed read or invalid publication leaves the last good value in place. */ }
    return current ?? cached();
  }

  return {
    cached,
    refresh() {
      // Coalesce a simultaneous focus, foreground and pull-to-refresh.
      inFlight ??= load().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  };
}
