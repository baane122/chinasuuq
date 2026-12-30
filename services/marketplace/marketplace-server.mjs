import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { BadSearch } from './marketplace-input.mjs';
import { createMarketplaceSearch } from './marketplaces.mjs';
import { config, ledgerPath } from './marketplace-config.mjs';
import { withVaultCredentials } from './vault-credentials.mjs';
import { openLedger, usage, stopProvider } from './storage.mjs';

const common={
  'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'same-origin','X-Frame-Options':'DENY'
};
const maxBytes=1_400_000;
async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim()!=='application/json' ||
      req.headers['content-encoding'] || Number(req.headers['content-length'])>maxBytes) throw new BadSearch();
  const chunks=[];
  let n=0;
  for await (const part of req) {
    n+=part.length;
    if(n>maxBytes) throw new BadSearch();
    chunks.push(part);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new BadSearch(); }
}

// One private Node process. A public HTTPS reverse proxy, if configured, must
// preserve Host and Origin. Never expose the staff review UI through that proxy.
export async function startMarketplaceServer({db,settings=config(),port=0,searchPage,reviewPage}={}) {
  const service=createMarketplaceSearch(db,settings);
  const publicHost=settings.origin && new URL(settings.origin).host;
  const view=searchPage??null;
  const review=publicHost?null:(reviewPage??null);
  const guests=new Map();
  // The full review and its stop-only controls never exist in public-host mode.
  const operator=review?randomBytes(24).toString('hex'):null;
  const operatorView=review?.replace('<head>', '<head><meta name="cs-review" content="'+operator+'">');
  let issuedAt=Date.now(), issued=0;
  const cookieName=publicHost?'__Host-csguest':'csguest';
  let local, active=0;
  const app=createServer(async (req,res)=>{
    const send=(status,data,headers={})=>{
      if(res.destroyed||res.writableEnded)return;
      res.writeHead(status,{...common,...headers});res.end(data);
    };
    const json=(status,data)=>send(status,JSON.stringify(data),{'Content-Type':'application/json; charset=utf-8'});
    try {
      // Same-machine admin backend only, including when a public Host is configured.
      // No forwarded traffic, cookies, user bearer credentials or browser origins.
      if(req.url==='/internal/usage'){
        const secret=settings.controlToken, supplied=req.headers['x-cs-operator'];
        if(req.method!=='POST' || req.headers.host!==new URL(local).host ||
           ['origin','sec-fetch-site','forwarded','x-forwarded-for','x-forwarded-host','authorization','cookie'].some(k=>k in req.headers) ||
           !/^[0-9a-f]{64}$/.test(secret||'') || !/^[0-9a-f]{64}$/.test(supplied||'') ||
           !timingSafeEqual(Buffer.from(secret),Buffer.from(supplied))) return json(404,{error:'missing'});
        const args=await body(req);
        if(args?.action==='stop' && ['apish','apify','dataguru'].includes(args.provider)) stopProvider(db,args.provider);
        else if(args?.action!=='read') return json(400,{error:'invalid_control'});
        return json(200,{budgets:usage(db).budgets,availability:service.availability()});
      }
      const base=settings.origin||local;
      if (req.headers.host!==(publicHost||new URL(local).host) || !/^\/(?!\/)/.test(req.url))
        return json(403,{error:'forbidden'});
      const url=new URL(req.url,base);
      if (url.origin!==base) return json(403,{error:'forbidden'});
      if (settings.photos && (req.method==='GET'||req.method==='HEAD') &&
          /^\/approved\/[a-zA-Z0-9_-]{43}\.jpg$/.test(req.url)) {
        const jpeg=settings.photos.get(req.url);
        if(!jpeg) return json(404,{error:'expired'});
        return send(200,req.method==='GET'?jpeg:null,{
          'Content-Type':'image/jpeg','Content-Length':jpeg.byteLength,'X-Robots-Tag':'noindex, noarchive, nosnippet',
          'Content-Security-Policy':"default-src 'none'"
        });
      }
      const native=req.headers['x-chinasuuq-client']==='mobile-v1' &&
        !('origin' in req.headers) && !('sec-fetch-site' in req.headers) && !req.headers.cookie;
      const token=native?/^Bearer ([0-9a-f]{48})$/.exec(req.headers.authorization||'')?.[1]:
        (req.headers.cookie||'').split(/;\s*/).find(c=>c.startsWith(cookieName+'='))?.slice(cookieName.length+1);
      const now=Date.now();
      const guest=guests.get(token);
      const valid=guest?.until>now && !!guest.native===native;
      if(req.url==='/api/mobile/photo-markets'&&req.method==='GET'){
        if(!native||!valid)return json(403,{error:'reload_search'});
        if(guest.start+60000<=now){guest.start=now;guest.count=0}
        if(++guest.count>12)return json(429,{error:'wait'});
        guest.photos=await service.photoMarketsReady();
        return json(200,{markets:guest.photos});
      }
      if(req.url==='/api/mobile/session' && req.method==='POST') {
        if(!native || req.headers.authorization) return json(403,{error:'forbidden'});
        if(issuedAt+60000<=now){issued=0;issuedAt=now}
        if(++issued>40) return json(429,{error:'wait'});
        if(guests.size>=1000) {
          for(const [id,record] of guests) if(record.until<=now) guests.delete(id);
          if(guests.size>=1000) return json(429,{error:'busy'});
        }
        const key=randomBytes(24).toString('hex');
        guests.set(key,{native:true,until:now+3600000,start:now,count:0,active:0});
        return json(200,{token:key});
      }
      if(operator && req.method==='POST' && req.url==='/api/review/usage') {
        if(!valid || native || req.headers.origin!==local || req.headers['x-cs-review']!==operator ||
           (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin'))
          return json(403,{error:'forbidden'});
        const args=await body(req);
        if(args?.action==='stop' && ['apish','apify','dataguru'].includes(args.provider)) stopProvider(db,args.provider);
        else if(args?.action!=='read') return json(400,{error:'invalid_control'});
        return json(200,{...usage(db),availability:service.availability()});
      }
      if(!native && req.method==='GET' && ((view && ['/','/search'].includes(url.pathname)) || (url.pathname==='/review' && review))) {
        let key=token;
        if(!valid) {
          if(guests.size>=1000) {
            for(const [id,record] of guests) if(record.until<=now) guests.delete(id);
            if(guests.size>=1000) return json(429,{error:'busy'});
          }
          key=randomBytes(24).toString('hex');
          guests.set(key,{until:now+3600000,start:now,count:0,active:0});
        } else guest.until=now+3600000;
        return send(200,url.pathname==='/review'?operatorView:view,{
          'Content-Type':'text/html; charset=utf-8',
          'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
          'Set-Cookie':cookieName+'='+key+'; HttpOnly; Path=/; Max-Age=3600; SameSite=Strict'+(publicHost?'; Secure':'')
        });
      }
      if(req.method!=='POST'||req.url!=='/api/marketplace/search') return json(404,{error:'missing'});
      if((!native && req.headers.origin!==base) || !valid ||
         (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin'))
        return json(403,{error:'reload_search'});
      if(guest.start+60000<=now){guest.start=now;guest.count=0}
      if(active>=8 || guest.active>=2 || ++guest.count>12) return json(429,{error:'wait'});
      active++;guest.active++;
      try {
        const input=await body(req);
        if (settings.apifyOnly && input?.photo !== undefined) {
          if(!native || !guest.photos?.length ||
             (input.market!=='auto' && !guest.photos.includes(input.market)))
            return json(403,{error:'check_photo_markets'});
        }
        if(!res.destroyed) return json(200,await service.search(input,token,guest.photos));
      } finally { active--;guest.active--; }
    } catch(err) {
      if(err instanceof BadSearch) return json(400,{error:'invalid_search'});
      return json(503,{error:'try_later'});
    }
  });
  app.requestTimeout=15000;
  app.headersTimeout=10000;
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve)});
  local='http://127.0.0.1:'+app.address().port;
  return {
    local, service, close:()=>new Promise(resolve=>app.close(resolve))
  };
}

if(import.meta.main) {
  process.umask(0o077);
  const db=openLedger(ledgerPath());
  const settings=await withVaultCredentials(config());
  const app=await startMarketplaceServer({db,settings,port:Number(process.env.PORT||4173)});
  console.log('ChinaSuuq search API', (settings.origin||app.local)+'/api/marketplace/search');
  console.table(app.service.availability());
  let stopping=false;
  for(const sig of ['SIGINT','SIGTERM']) process.on(sig,async ()=>{
    if(stopping) return;
    stopping=true;
    await app.close();
    db.close();
  });
}

