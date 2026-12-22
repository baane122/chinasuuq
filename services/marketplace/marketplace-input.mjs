import { parseProductLink } from './product-link.mjs';
export const markets = Object.freeze(['1688', 'alibaba', 'yiwugo', 'chinagoods']);
const paths = {
  '1688': /^\/(?:offer|product)\/(\d{5,32})(?:\.html?)?\/?$/i,
  alibaba: /^\/(?:product-detail|product)\/(?:[^/]+_)?(\d{5,32})(?:\.html?)?\/?$/i,
  yiwugo: /^\/product\/detail\/(\d{5,32})(?:\.html?)?\/?$/i,
  chinagoods: /^\/(?:product|product-detail|goods|item|a)\/(?:[^/]+\/)?(?:[^/]+[_-])?(\d{5,32})(?:\.html?)?\/?$/i
};
export class BadSearch extends Error {
  constructor(){super('Invalid search input')}
}

// Only a validated numeric ID travels to a detail service. Never request a pasted URL,
// follow share redirects or forward tracking parameters, cookies or share messages.
export function productLink(raw) {
  const matches = raw.match(/(?<![a-z0-9_.-])(?:https?:\/\/|(?:[a-z0-9-]+\.)*(?:1688|yiwugo|alibaba|chinagoods)\.com\/|www\.)[^\s<>"'，。；！、]+/ig);
  if (!matches) {
    if (/(?:[a-z][a-z0-9+.-]*:\/\/|(?:\b[\w-]+\.)+[a-z]{2,}\b\/|^www\.|^(data|javascript|file):)/i.test(raw))
      throw new BadSearch();
    return null;
  }
  if (matches.length!==1 || matches[0].includes('\\') || raw.startsWith('//') ||
      (raw.indexOf(matches[0])>0 && !/[\s:：(<【"'“]/u.test(raw[raw.indexOf(matches[0])-1]))) throw new BadSearch();
  let u;
  try {
    const candidate = matches[0].replace(/[)\].,!?;:]+$/, '');
    u = new URL(/^https?:\/\//i.test(candidate) ? candidate : 'https://'+candidate);
  } catch { throw new BadSearch(); }
  if (u.username || u.password || u.port || !['https:','http:'].includes(u.protocol)) throw new BadSearch();
  const recognized=parseProductLink(matches[0]);
  const market=recognized?.market;
  if (!market) throw new BadSearch();
  const ids = new Set();
  const pathId = recognized.productId || paths[market].exec(u.pathname)?.[1];
  if (pathId) ids.add(pathId);
  if (pathId || /^\/(?:offer|product|product-detail|detail|item|goods|goodsdetail)(?:\/detail)?(?:\.html?)?\/?$/i.test(u.pathname)) {
    for (const [key,value] of u.searchParams) {
      if (/^(?:id|offer_?id|product_?id|goods_?id|item_?id)$/i.test(key)) ids.add(value);
    }
  }
  const [id] = ids;
  if (ids.size!==1 || !/^[1-9]\d{4,31}$/.test(id)) throw new BadSearch();
  return {kind:'link',market,needle:id};
}

const translations = new Map(Object.entries({
  'cabaayad':'abaya', 'cabaayado':'abayas', 'kabo':'shoes', 'kabaha':'shoes',
  'boorso':'bag', 'boorsooyin':'bags', 'boorso dugsi':'school bag', 'boorso dhabarka':'backpack',
  'boorso gacmeed':'handbag', 'sameecado':'earphones', 'sameecado bilaa fiilo ah':'wireless earbuds',
  'saacad':'watch', 'saacad casri ah':'smartwatch', 'qalabka jikada':'kitchen utensils',
  'nalalka cadceedda':'solar lights', 'nalalka qorraxda':'solar lights',
  'dhalo biyo':'water bottle', 'xijaab':'hijab', 'cadar':'perfume', 'rooga':'rug',
  'dharka carruurta':'children clothing', 'kabaha ciyaaraha':'sports shoes', 'alaabta guriga':'household goods'
}));

export function parseMarketplaceInput(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object' ||
    Object.keys(input).some(k=>!['text','market','photo','consent'].includes(k))) throw new BadSearch();
  const {market='auto',text,photo,consent}=input;
  if (market!=='auto' && !markets.includes(market)) throw new BadSearch();
  if (photo!==undefined) {
    const prefix='data:image/jpeg;base64,';
    if (consent!==true || text!==undefined || typeof photo!=='string' ||
      !photo.startsWith(prefix) || photo.length>1398104+prefix.length) throw new BadSearch();
    const encoded=photo.slice(prefix.length);
    const bytes=Buffer.from(encoded,'base64');
    if (bytes.length>1048576 || bytes.length<32 || bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 ||
        bytes.toString('base64')!==encoded) throw new BadSearch();
    return {kind:'photo', market, bytes};
  }
  if (typeof text!=='string' || text.length>2048 || consent!==undefined ||
    /[\0-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)) throw new BadSearch();
  const term=text.normalize('NFC').trim().replace(/\s+/gu,' ');
  const hit=productLink(term);
  if (hit) {
    if (market!=='auto' && market!==hit.market) throw new BadSearch();
    return hit;
  }
  if (!term || term.length>160) throw new BadSearch();
  const translated=translations.get(term.toLowerCase());
  return {kind:'text', market, needle:translated||term};
}
