// Shared with the offline browser. Parsing a link never opens a site or follows a redirect.
// A recognizable site with no stable product ID is suitable for manual review only.
export function parseProductLink(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\\\u202A-\u202E\u2066-\u2069]/u.test(value)) return null;
  const hosts = {
    '1688': ['1688.com','www.1688.com','m.1688.com','detail.1688.com','detail.m.1688.com','qr.1688.com'],
    'alibaba': ['alibaba.com','www.alibaba.com','m.alibaba.com','mobile.alibaba.com'],
    'yiwugo': ['yiwugo.com','www.yiwugo.com','en.yiwugo.com','m.yiwugo.com'],
    'chinagoods': ['chinagoods.com','www.chinagoods.com','en.chinagoods.com','m.chinagoods.com','h5.chinagoods.com']
  };
  const raw = value.trim();
  const pieces = raw.match(/https?:\/\/[^\s<>"'“”。，；【】]+/gi);
  if (pieces && pieces.length !== 1) return null;
  if (pieces && !(/^(?:https?:\/\/)/i.test(raw) || /[\s:：(<【"'“]/u.test(raw.charAt(raw.indexOf(pieces[0])-1)))) return null;
  const candidate = (pieces?.[0] || ('https://' + raw)).replace(/[),.;!?}\]）]+$/, '');
  if (candidate.length > 2048 || /[\s\\]|https?:\/\//i.test(candidate.replace(/^https?:\/\//i,''))) return null;
  const origin = /^https?:\/\/([a-z0-9.-]+)(?:[/?#]|$)/i.exec(candidate);
  if (!origin || /(?:\/|%2f)(?:\.|%2e){1,2}(?:\/|%2f|[?#]|$)/i.test(candidate)) return null;
  let parsed;
  try { parsed = new URL(candidate); } catch { return null; }
  const { hostname, pathname, searchParams } = parsed;
  const market = Object.keys(hosts).find(m => hosts[m].includes(hostname));
  if (!market || hostname !== origin[1].toLowerCase() || /%(?:00|0a|0d|2f|5c)/i.test(pathname)) return null;
  const patterns = {
    '1688': /^\/offer\/([1-9]\d{0,31})(?:\.html?)?\/?$/i,
    'yiwugo': /^\/product\/detail\/([1-9]\d{0,31})(?:\.html?)?\/?$/i,
    'chinagoods': /^\/product\/([1-9]\d{0,31})(?:\.html?)?\/?$/i,
    'alibaba': /^\/product-detail\/(?:[\w%.-]{1,360}_)?([1-9]\d{0,31})(?:\.html?)?\/?$/i
  };
  let productId = patterns[market].exec(pathname)?.[1] ?? null;
  if (!productId && market === 'alibaba' && hostname === 'm.alibaba.com')
    productId = /^\/product\/([1-9]\d{0,31})(?:\/[\w%.-]{1,360})?\/?$/i.exec(pathname)?.[1] ?? null;
  const idParams = {
    '1688': ['offerId','offer_id'],
    'alibaba': ['productId','product_id'],
    'yiwugo': ['productId','product_id'],
    'chinagoods': ['productId','product_id']
  }[market].flatMap(k=>searchParams.getAll(k));
  if (productId && idParams.some(id => id !== productId)) return null;
  const key = productId ? market+'-'+productId : null;
  // Unknown routes retain no query string, hash, session identifiers or tracking parameters.
  return { market, productId, key, url: 'https://'+hostname+pathname };
}

export function sameProductLink(left, right) {
  const key = parseProductLink(left)?.key;
  return !!key && key === parseProductLink(right)?.key;
}
