// Only the published staging wallet IDs are accepted. Validate strings to preserve leading zeros.
// https://developer.sifalopay.com/docs/sandbox
import { createHmac, timingSafeEqual } from 'node:crypto';

const waafi = {
  gateway:'waafi', paymentType:'WAAFI',
  accounts:new Set(['61','63'].flatMap(prefix=>['1','2','3','4'].map(end=>'252'+prefix+end.repeat(7))))
};
const eDahab = { gateway:'edahab', paymentType:'EDAHAB',
  accounts:new Set(['252621111111','252622222222','252651111111','252652222222']) };
const premier = { gateway:'pbwallet', paymentType:'PREMIER WALLET',
  accounts:new Set([...eDahab.accounts].map(n=>'00'+n)) };
const methods = new Map([
  ['evc', waafi], ['zaad', waafi], ['sahal', waafi], ['waafi', waafi],
  ['edahab', eDahab], ['premier', premier]
]);

export function sandboxWallet(method, account) {
  const provider = methods.get(method);
  if (!provider || typeof account !== 'string') throw new Error('Unknown wallet');
  const normalized = /^\d{9}$/.test(account) ? '252'+account : account;
  if (!provider.accounts.has(normalized)) throw new Error('Use an approved sandbox account');
  return { gateway:provider.gateway, paymentType:provider.paymentType, account:normalized };
}

export function walletTag(secret, orderId, method, account) {
  return createHmac('sha256', secret).update(JSON.stringify(['wallet-v1',orderId,method,account])).digest('hex');
}

export function checkVerifiedWallet(secret, intent, row) {
  const expected = sandboxWallet(intent.method, row.account);
  const tag = walletTag(secret, intent.order_id, intent.method, expected.account);
  if (row.payment_type !== expected.paymentType ||
      !timingSafeEqual(Buffer.from(tag,'hex'), Buffer.from(intent.account_tag,'hex'))) {
    throw new Error('Wallet mismatch');
  }
}
