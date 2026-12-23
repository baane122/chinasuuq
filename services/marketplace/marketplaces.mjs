import { createHash } from 'node:crypto';
import { markets, parseMarketplaceInput } from './marketplace-input.mjs';
import { lookupApish } from './apish.mjs';
import { planApify, lookupApify } from './apify.mjs';
import { reserve, stopProvider } from './storage.mjs';

const empty=(market,state)=>({market,state,items:[],cached:false,fetchedAt:null});
const digest=x=>createHash('sha256').update(x).digest('hex');

// One source per exact URL, independent jobs for text or photo. This customer
// endpoint never reads the sample catalog or the private staff-only leads API.
export function createMarketplaceSearch(db, {
  approvedMarkets=[], approvedImages=[], photoMarkets=[], apishKey, apifyToken,
  photos=null, fetcher=globalThis.fetch, limit=5
}={}) {
  if (!Number.isSafeInteger(limit) || limit<1 || limit>20) throw Error('Invalid result limit');
  const approved=new Set(approvedMarkets);
  const showImages=new Set(approvedImages);
  const photoAllowed=new Set(photoMarkets);
  const flights=new Map(), cache=new Map();

  function plan(market,kind) {
    if (!approved.has(market)) return empty(market,'source-off');
    const actor=planApify(market,kind,limit);
    const provider=actor?'apify':'apish';
    const secret=actor?apifyToken:apishKey;
    if (!secret?.trim()) return empty(market,'source-off');
    if (kind==='photo' && (!photoAllowed.has(market) || !photos)) return empty(market,'photo-off');
    return {market,kind,provider,secret,ceiling:actor?.ceiling??1};
  }
  async function retrieve(job,needle) {
    const {market,provider}=job;
    const reservation=reserve(db,job);
    if (reservation===null) return empty(market,'allowance-stop');
    let source;
    try {
      const result=await (provider==='apify'?lookupApify:lookupApish)({...job,fetcher,limit,needle});
      const items=result.items.map(row=>({...row,market,image:showImages.has(market)?row.image:null}));
      source={market,state:items.length?'results':'no-match',items,cached:!!result.cached,
        fetchedAt:result.fetchedAt??(result.cached?null:new Date().toISOString())};
    } catch(e) {
      if (e?.code==='UNEXPECTED_CREDITS') stopProvider(db,provider);
      source=empty(market,'unavailable');
    }
    db.prepare('UPDATE meter SET outcome=? WHERE id=?').run(source.state,reservation);
    return source;
  }

  async function fetchSource(job,needle,fingerprint,scope) {
    if (job.state) return job;
    const key=digest(JSON.stringify([scope,job.market,job.kind,fingerprint]));
    const cached=cache.get(key);
    if (cached?.until>Date.now()) return {...cached.source,cached:true};
    if (flights.has(key)) return flights.get(key);
    if (flights.size>=16) return empty(job.market,'busy');
    const task=retrieve(job,needle).then(source=>{
      // Short, guest-scoped cache. Store neither a photograph nor its URL.
      const ttl=source.state==='results'?120000:15000;
      if(cache.size>=256) cache.delete(cache.keys().next().value);
      cache.set(key,{source,until:Date.now()+ttl});
      return source;
    }).catch(()=>empty(job.market,'unavailable')).finally(()=>flights.delete(key));
    flights.set(key,task);
    return task;
  }

  async function search(input,scope) {
    if (!scope || typeof scope!=='string') throw new Error('Guest session required');
    const {kind,market,needle,bytes}=parseMarketplaceInput(input);
    const jobs=(market==='auto'?markets:[market]).map(m=>plan(m,kind));
    const fingerprint=digest(bytes??needle);
    let picture=null;
    try {
      if (kind==='photo' && jobs.some(j=>!j.state)) {
        picture=await photos.publish(bytes);
        if(!picture) return {kind,sources:jobs.map(j=>j.state?j:empty(j.market,'busy'))};
      }
      const sources=await Promise.all(jobs.map(job=>fetchSource(job,picture?.url??needle,fingerprint,scope)));
      return structuredClone({kind,sources});
    } finally { picture?.release(); }
  }
  return {search, availability:()=>markets.map(market=>({
    market,...Object.fromEntries(['text','link','photo'].map(kind=>{
      const p=plan(market,kind);
      if (p.state) return [kind,p.state];
      const budget=db.prepare('SELECT * FROM budgets WHERE provider=?').get(p.provider);
      return [kind,budget?.expires_at>Date.now()+120000 && budget.granted-budget.reserved>=p.ceiling?
        'configured':'allowance-stop'];
    }))
  }))};
}
