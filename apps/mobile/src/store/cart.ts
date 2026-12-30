import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isMarketProduct, marketSnapshot, listingOptions } from "@/lib/listingCart";
import { getFxSync } from "@/lib/exchange";
import { CART_STORAGE_KEY } from "@/lib/constants";
import type { CartItem, Product } from "@/types";

/**
 * THE CART BELONGS TO AN ACCOUNT, NOT TO THE DEVICE.
 *
 * These phones are handed from one person to the next and the cart FAB is
 * visible to guests, so one global AsyncStorage key meant the next person
 * opened a basket of lines they never added — with someone else's prices and
 * totals on them. The owner's rule is that a basket must survive a logout, so
 * the entry is NAMESPACED instead of purged:
 *   `chinasuuq-cart:<user id>` while signed in, `chinasuuq-cart:guest` for an
 *   anonymous session.
 * setCartScope() below is the only thing that moves that pointer: signing in
 * re-reads that account's own entry, signing out blanks memory and points back
 * at `guest`, so nothing signed-in is reachable from an anonymous session (and
 * a guest basket on a fresh device keeps working exactly like before).
 */
const GUEST_SCOPE = "guest";

/** The order API accepts a single variant string. Keep option names alongside
 * their values so staff can distinguish a size from a style or model number. */
export function describeCartOptions(item: CartItem): string {
  return Object.entries(item.selected_options ?? {})
    .filter(([, value]) => value?.trim())
    .map(([label, value]) => label + ": " + value.trim())
    .join(" · ") || item.variant?.name || "";
}

/** Account the persisted cart currently reads and writes. */
let cartScope = GUEST_SCOPE;

/**
 * True only around the blank write setCartScope() performs itself.
 *
 * This used to be a freeze for the WHOLE switch, and it DROPPED writes instead
 * of queueing them: a customer who added an item while sign-in was restoring
 * the session had that line persisted nowhere, and the rehydrate right after
 * then overwrote memory with the stored basket — the add vanished with no
 * error anywhere. Only our own blank is suppressed now; a real mutation during
 * the switch still writes.
 */
let suppressWrite = false;

/** Counts account switches so a stale rehydrate cannot overwrite the basket a
 *  NEWER switch already loaded. */
let scopeSwitch = 0;

/** Which AsyncStorage entry the current scope owns. */
const scopedCartKey = (name: string) => `${name}:${cartScope}`;

const cartStorage = createJSONStorage<{ items: CartItem[] }>(() => ({
  getItem: async (name) => await AsyncStorage.getItem(scopedCartKey(name)),
  setItem: async (name, value) => {
    if (suppressWrite) return;
    await AsyncStorage.setItem(scopedCartKey(name), value);
  },
  removeItem: async (name) => await AsyncStorage.removeItem(scopedCartKey(name)),
}));

/**
 * Installs from before this change persisted ONE unscoped basket for the whole
 * device. Nothing can say whose it was, and handing it to the next person is
 * the leak being fixed, so it is dropped rather than adopted by whoever boots
 * first. No write ever uses the bare key again.
 */
void AsyncStorage.removeItem(CART_STORAGE_KEY).catch(() => {});

interface CartStore {
  items: CartItem[];
  addItem: (product: Product, quantity: number, options?: Record<string, string>, meta?: { estimated_kg?: number; estimated_cbm?: number; exchange_rate?: number }) => void;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
  getTotal: () => { items: number; subtotalUSD: number };
  getMarketplaceCount: () => number;
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (product, quantity, options = {}, meta = {}) => {
        const supplier = isMarketProduct(product);
        if (supplier) {
          // Never rely on the view alone. Recheck the increment and the total
          // after merging an existing supplier line before committing any money.
          options = listingOptions(product);
          if (!Number.isSafeInteger(quantity) || quantity <= 0) return;
        }
        const existing = get().items.find(
          (i) =>
            i.product.id === product.id &&
            i.product.marketplace === product.marketplace &&
            Object.keys(i.selected_options ?? {}).length === Object.keys(options).length &&
            Object.entries(options).every(([key, value]) => i.selected_options?.[key] === value)
        );
        // Stamp the same CNY-per-USD rate we used for the math; the caller's
        // capture-time rate wins, otherwise read the live FX store.
        const fxRate =
          Number(meta.exchange_rate) > 0 ? Number(meta.exchange_rate) : getFxSync().cnyPerUsd;
        if (supplier) {
          const capture = marketSnapshot(product, (existing?.quantity ?? 0) + quantity, fxRate);
          if (!capture) return;
          product = capture;
        }
        const cny = product.price_cny_min || product.price_cny_max || 0;
        const usdFromCny = cny > 0 ? cny / fxRate : 0;
        // When there is a yuan cost, USD is DERIVED from it at the rate we
        // stamp — that is the only way `exchange_rate` is honestly "the rate
        // used". Only CNY-less lines (USD-native marketplaces) keep their
        // stored price_usd_estimated.
        const usdEst = usdFromCny > 0 ? usdFromCny : product.price_usd_estimated > 0 ? product.price_usd_estimated : 0;
        const snapshot = {
          ...product,
          price_cny_min: cny,
          price_cny_max: cny,
          price_usd_estimated: usdEst,
        };
        if (existing) {
          // A re-add is a FRESH price capture, so all three money numbers are
          // stamped from it together. They used to be merged one at a time
          // (`cny || old`, `Math.max(oldUsd, newUsd)` and an `exchange_rate`
          // written only on the first add), so one line could describe three
          // different moments — and checkout sends all three to createOrder,
          // which billed a price cut at the old high figure while the preview
          // disagreed with the server. Last write wins: the unit price the
          // customer was just shown is the unit price the order carries.
          // Quantity still just bumps.
          const freshCapture = usdEst > 0;
          set({
            items: get().items.map((i) =>
              i.id === existing.id
                ? {
                    ...i,
                    product: freshCapture ? snapshot : i.product,
                    quantity: i.quantity + quantity,
                    // A capture with no price at all keeps the whole old trio
                    // instead of mixing one new number into two stale ones.
                    price_cny_snapshot: freshCapture ? cny : i.price_cny_snapshot,
                    price_usd_estimated: freshCapture ? usdEst : i.price_usd_estimated,
                    exchange_rate: freshCapture ? fxRate : i.exchange_rate,
                    estimated_kg: meta.estimated_kg ?? i.estimated_kg,
                    estimated_cbm: meta.estimated_cbm ?? i.estimated_cbm,
                  }
                : i
            ),
          });
        } else {
          set({
            items: [
              ...get().items,
              {
                id: `cart-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                product_id: product.id,
                product: snapshot,
                quantity,
                selected_options: options,
                price_cny_snapshot: cny,
                price_usd_estimated: usdEst,
                exchange_rate: fxRate,
                estimated_kg: meta.estimated_kg,
                estimated_cbm: meta.estimated_cbm,
                added_at: new Date().toISOString(),
              },
            ],
          });
        }
      },
      removeItem: (id) =>
        set({ items: get().items.filter((i) => i.id !== id) }),
      updateQuantity: (id, quantity) => {
        const line = get().items.find(i => i.id === id);
        if (line && isMarketProduct(line.product)) {
          // Deletion uses removeItem. Never turn a decrease below MOQ into a deletion.
          const rate = getFxSync().cnyPerUsd;
          const next = marketSnapshot(line.product, quantity, rate);
          if (!next) return;
          set({ items: get().items.map(i => i.id === id ? {
            ...i, quantity, product: next, exchange_rate: rate,
            price_cny_snapshot: next.price_cny_min, price_usd_estimated: next.price_usd_estimated,
          } : i) });
          return;
        }
        if (quantity <= 0) {
          set({ items: get().items.filter((i) => i.id !== id) });
        } else {
          set({
            items: get().items.map((i) =>
              i.id === id ? { ...i, quantity } : i
            ),
          });
        }
      },
      clearCart: () => set({ items: [] }),
      getTotal: () => ({
        items: get().items.reduce((sum, i) => sum + i.quantity, 0),
        subtotalUSD: get().items.reduce(
          (sum, i) => sum + i.price_usd_estimated * i.quantity,
          0
        ),
      }),
      getMarketplaceCount: () => new Set(get().items.map((i) => i.product.marketplace)).size,
    }),
    {
      // Base name only: the storage adapter above appends the account scope, so
      // this constant never names a real entry on its own.
      name: CART_STORAGE_KEY,
      storage: cartStorage,
      partialize: (state) => ({ items: state.items }),
      // Off: automatic hydration fires at module import, before setCartScope
      // has chosen which account's namespace to read, so it replayed the GUEST
      // basket into memory at arbitrary moments — including right after a
      // sign-in had already loaded that account's own basket. The explicit
      // hydrate calls below are the only readers now.
      skipHydration: true,
    }
  )
);

/**
 * Point the persisted cart at an account (or back at the guest namespace) and
 * load whatever that scope already holds. store/auth.ts is the only caller:
 * sign-in, session restore and sign-out are where the signed-in identity
 * changes.
 */
export async function setCartScope(userId?: string | null): Promise<void> {
  const next = userId?.trim() || GUEST_SCOPE;
  if (next === cartScope) return;
  cartScope = next;
  const mySwitch = ++scopeSwitch;
  // Blank memory before reading the new scope: every screen reads this store
  // live, and an empty basket is honest while the right one loads. Suppressed
  // so this blank never lands in the entry we just switched TO.
  suppressWrite = true;
  useCartStore.setState({ items: [] });
  suppressWrite = false;
  await hydrateActiveScope();
  if (mySwitch !== scopeSwitch) return;
}

/**
 * Hydrations run one at a time. Two account switches in a row (a sign-out
 * landing after the next sign-in) used to race: whichever AsyncStorage read
 * resolved last won, so the previous account's basket could be the one left in
 * memory.
 */
let hydrateChain: Promise<void> = Promise.resolve();

function hydrateActiveScope(): Promise<void> {
  const run = async () => {
    await useCartStore.persist.rehydrate();
  };
  const next = hydrateChain.then(run, run);
  hydrateChain = next.catch(() => {});
  return next;
}

// The guest basket is this device's first scope, and persist's automatic
// hydration is off (it fired at import, before setCartScope had chosen a
// scope). Kick the read off here instead.
void hydrateActiveScope();
