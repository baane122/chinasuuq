type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type Publication = { value: unknown; updated_at: string } | null;

// Public content only. Keep customer details and resolved messages out of storage.
export function createPublicationSource<T>(
  key: string, fallback: T, schema: { parse(value: unknown): T },
  storage: Storage, read: () => Promise<Publication>,
) {
  let current: T | undefined;
  let inFlight: Promise<T> | undefined;

  async function cached() {
    if (!current) {
      try {
        const value = await storage.getItem(key);
        // A slow storage read must never replace a newer network response.
        if (value) current ??= schema.parse(JSON.parse(value));
      } catch { /* A corrupt cache is equivalent to a first launch. */ }
    }
    return current ?? fallback;
  }

  async function load() {
    try {
      const row = await read();
      // Only an authoritative empty response resets a previous publication.
      const next = row === null ? fallback : schema.parse(row.value);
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
