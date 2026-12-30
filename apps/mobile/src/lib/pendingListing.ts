import type { Product } from "@/types";

type Stage = (product: Product, quantity: number) => boolean;
export type PendingListing = { product: Product; quantity: number; account: string };

// Only the focused screen may accept an add. Nothing goes in route parameters,
// AsyncStorage or the guest cart, even if the customer abandons sign-in.
let receive: Stage | undefined;
export function stageListingForLogin(product: Product, quantity: number): boolean {
  return receive?.(product, quantity) ?? false;
}

export function createListingLogin(isGuest: () => boolean, onExpire: () => void) {
  let pending: PendingListing | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expires = 0;
  let reviewing = false;
  function clear() {
    clearTimeout(timer);
    pending = null;
    reviewing = false;
  }
  const stage: Stage = (product, quantity) => {
    if (!isGuest() || pending || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000 ||
        product.attributes?.chinasuuq_origin !== "market-search") return false;
    pending = { product, quantity, account: "" };
    expires = Date.now() + 5 * 60_000;
    timer = setTimeout(() => { clear(); onExpire(); }, 5 * 60_000);
    return true;
  };
  return {
    focus(account: string | undefined) {
      if (account && pending?.account === account && Date.now() < expires) {
        reviewing = true;
        return pending;
      }
      clear();
      if (!account) receive = stage;
      return null;
    },
    blur() {
      if (receive === stage) receive = undefined;
      if (reviewing) clear();
    },
    // Only a guest -> first account transition while the login route is open.
    accountChanged(previous?: string, account?: string) {
      if (!pending) return;
      if (previous || !account || receive === stage || pending.account) clear();
      else pending.account = account;
    },
    confirm(intent: PendingListing, account?: string) {
      if (!reviewing || !account || intent !== pending || account !== pending.account || Date.now() >= expires)
        return false;
      clear();
      return true;
    },
    clear,
    dispose() {
      if (receive === stage) receive = undefined;
      clear();
    },
  };
}
