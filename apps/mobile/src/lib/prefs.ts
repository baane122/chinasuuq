/**
 * Device-local checkout preferences.
 *
 * Both of these were decorative before: Settings wrote the freight choice to
 * component state that reset on every visit, and Payment Methods wrote the
 * preferred channel to an AsyncStorage key nothing read. Checkout then always
 * started on "air" and an empty payment method, so the customer's choice was
 * never honoured. One module owns the keys now so the writer and the reader
 * cannot drift apart again.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const SHIPPING_KEY = "chinasuuq-preferred-shipping";
const PAYMENT_KEY = "chinasuuq-preferred-payment";

export type ShippingPref = "air" | "sea";

export async function readShippingPref(): Promise<ShippingPref | null> {
  try {
    const raw = await AsyncStorage.getItem(SHIPPING_KEY);
    return raw === "air" || raw === "sea" ? raw : null;
  } catch (e) {
    console.warn("[prefs] shipping preference unreadable", e);
    return null;
  }
}

/** True when the device actually stored it. Callers that render the choice as
 *  "saved" need the verdict: this used to swallow its own rejection, so a
 *  failed write still left the picked row highlighted. */
export async function writeShippingPref(value: ShippingPref): Promise<boolean> {
  try {
    await AsyncStorage.setItem(SHIPPING_KEY, value);
    return true;
  } catch (e) {
    console.warn("[prefs] shipping preference not persisted", e);
    return false;
  }
}

export async function readPaymentPref(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(PAYMENT_KEY);
  } catch (e) {
    console.warn("[prefs] payment preference unreadable", e);
    return null;
  }
}

/** See writeShippingPref — the boolean is the device's answer. */
export async function writePaymentPref(value: string): Promise<boolean> {
  try {
    await AsyncStorage.setItem(PAYMENT_KEY, value);
    return true;
  } catch (e) {
    console.warn("[prefs] payment preference not persisted", e);
    return false;
  }
}
