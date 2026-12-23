import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketplaceCredentialHandler } from '../supabase/functions/_shared/marketplace-key-handler.ts';
import { createMarketplaceWorkerHandler } from '../supabase/functions/_shared/marketplace-worker-handler.ts';
import { withVaultCredentials } from '../../../services/marketplace/vault-credentials.mjs';

const key='synthetic-key-not-real';
const origin='https://chinasuuq.com';
const request=(method,body,headers={})=>new Request('https://example.test/functions/v1/marketplace-credentials',{
  method,headers:{'content-type':'application/json',origin,...headers},...(body===undefined?{}:{body:JSON.stringify(body)})
});
const status=[{provider:'apish',configured:true,updated_at:'2026-12-23T00:00:00Z',api_key:key},{provider:'apify',configured:false,updated_at:null}];
const manager={ok:true,userId:'synthetic-actor',canManage:true};
function setup(access=manager) {
  let writes=[];
  const h=createMarketplaceCredentialHandler({
    allowedOrigins:[origin],authorize:async()=>access,readStatus:async()=>status,
    save:async (provider,secret,actor)=>{
      writes.push({provider,secret,actor});
      return [{provider,configured:true,updated_at:'2026-12-23T01:00:00Z',api_key:secret}];
    }
  });
  return {h,writes};
}
test('GET strips raw and extra fields; manager save never returns supplied key or writes other data',async()=>{
 const {h,writes}=setup(); const read=await h(request('GET')); const json=await read.json();
 assert.equal(read.status,200); assert.equal(read.headers.get('cache-control'),'private, no-store');
 assert.equal(json.providers.length,2); assert.equal(JSON.stringify(json).includes(key),false);
 assert.equal(writes.length,0);
 const saved=await h(request('POST',{provider:'apish',api_key:key})); const result=await saved.json();
 assert.equal(saved.status,200); assert.equal(JSON.stringify(result).includes(key),false);
 assert.deepEqual(writes,[{provider:'apish',secret:key,actor:'synthetic-actor'}]);
 assert.equal(result.activation,'manual_gateway_setup_required');
});
test('ordinary active staff cannot save; read-only state not confused with activation',async()=>{
 const {h,writes}=setup({...manager,canManage:false});
 assert.equal((await h(request('POST',{provider:'apify',api_key:key}))).status,403);
 assert.equal(writes.length,0);
 assert.equal((await (await h(request('GET'))).json()).can_manage,false);
});
test('unauthorized, inactive and invalid credential/body/origin do not write',async()=>{
 const {h,writes}=setup();
 for(const input of [{provider:'bad',api_key:key},{provider:'apish',api_key:'short'}, {provider:'apify',api_key:'****masked****'},{provider:'apish',api_key:key,enable:true}]){
  assert.equal((await h(request('POST',input))).status,422);
 }
 assert.equal((await h(request('POST',{provider:'apish',api_key:key},{origin:'https://other.test'}))).status,403);
 assert.equal(writes.length,0);
 const inactive=setup({ok:false,status:403,error:'active_staff_required'});
 assert.equal((await inactive.h(request('GET'))).status,403);
 assert.equal(inactive.writes.length,0);
});
test('worker is dedicated-auth only: wrong token, browser origin and cookie receive no keys',async()=>{
 const token='a'.repeat(64); let reads=0;
 const handler=createMarketplaceWorkerHandler({token:()=>token,read:async p=>{reads++;return p==='apish'?key:null}});
 const req=(headers)=>new Request('https://example.test/worker',{method:'POST',headers});
 for(const headers of [{Authorization:'Bearer '+'b'.repeat(64)},{Authorization:'Bearer '+token,origin},{Authorization:'Bearer '+token,cookie:'sid=abc'},{}]){
  assert.equal((await handler(req(headers))).status,404);
 }
 assert.equal(reads,0);
 const valid=await handler(req({Authorization:'Bearer '+token}));
 assert.equal(valid.status,200); assert.equal(valid.headers.has('access-control-allow-origin'),false);
 assert.equal(valid.headers.get('cache-control'),'private, no-store');
 assert.deepEqual(await valid.json(),{apish:key,apify:null}); assert.equal(reads,2);
});
test('worker retrieval requires explicit operator opt-in; retains existing budget/right settings; no stale env fallback',async()=>{
 const settings={approvedMarkets:[],approvedImages:[],photoMarkets:[],apishKey:'old-env-key',apifyToken:'old-env-token'};
 let calls=0;
 const fetcher=async(url,init)=>{calls++;assert.equal(init.redirect,'error');assert.equal(url,'https://athkmrvsaijwgsyvwrbp.supabase.co/functions/v1/marketplace-worker-keys');
 return new Response(JSON.stringify({apish:key,apify:null}),{status:200})};
 assert.equal(await withVaultCredentials(settings,{},fetcher),settings); assert.equal(calls,0);
 const env={CS_VAULT_KEYS_ENABLED:'true',CS_VAULT_WORKER_URL:'https://athkmrvsaijwgsyvwrbp.supabase.co/functions/v1/marketplace-worker-keys',CS_VAULT_WORKER_TOKEN:'c'.repeat(64)};
 const configured=await withVaultCredentials(settings,env,fetcher);
 assert.equal(calls,1); assert.deepEqual(configured.approvedMarkets,[]); assert.deepEqual(configured.approvedImages,[]); assert.deepEqual(configured.photoMarkets,[]);
 assert.equal(configured.apishKey,key); assert.equal(configured.apifyToken,undefined);
 await assert.rejects(withVaultCredentials(settings,{...env,CS_VAULT_WORKER_URL:'https://other.test'},fetcher),/setup required/); assert.equal(calls,1);
});
