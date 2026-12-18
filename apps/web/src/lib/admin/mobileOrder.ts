// The static website build excludes apps/mobile. Keep the labels that ship in
// Android build 5 here and check them against its tracker in the contract test.
export const mobileStages: Record<string, [string, string]> = {
  pending: ["Awaiting confirmation", "Sugaya xaqiijin"],
  confirmed: ["Confirmed", "La xaqiijiyay"],
  purchasing: ["Purchasing", "Iibsigu wuu socdaa"],
  purchased: ["Purchased", "La iibsaday"],
  in_transit_china: ["In transit in China", "Ku safraya Shiinaha"],
  warehouse: ["In warehouse", "Bakhaarka ayuu joogaa"],
  inspection: ["Inspection", "Baaritaanka"],
  consolidated: ["Consolidated", "La isku daray"],
  shipped: ["Shipped", "La soo diray"],
  in_transit: ["In transit", "Jidka ayuu ku jiraa"],
  arrived_somalia: ["Arrived in Somalia", "Soomaaliya ayuu yimid"],
  customs: ["Customs clearance", "Kastamka"],
  ready_for_pickup: ["Ready for pickup", "Diyaar u ah qaadasho"],
  out_for_delivery: ["Out for delivery", "Waa la kuu wadaa"],
  delivered: ["Delivered", "La gaarsiiyay"],
  cancelled: ["Cancelled", "La joojiyay"],
};
const payments: Record<string, [string, string]> = {
  paid: ["Paid", "La bixiyay"],
  confirmed: ["Paid", "La bixiyay"],
  pending: ["Pending", "La sugayo"],
  failed: ["Failed", "Waa lagu guuldarraystay"],
  refunded: ["Refunded", "Lacagtii waa la celiyay"],
};
export function customerLabels(status: string, payment?: string | null) {
  const stage = Object.hasOwn(mobileStages, status) ? mobileStages[status] : ["Status unavailable", "Xaalad aan la aqoon"];
  const paid = payment && Object.hasOwn(payments, payment) ? payments[payment] : null;
  return { stage, paid };
}
