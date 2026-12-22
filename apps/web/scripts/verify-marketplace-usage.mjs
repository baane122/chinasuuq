// Standalone test process. All requests use synthetic fixtures, with no credentials or writes.
import assert from 'node:assert/strict';
import { POST } from '../src/app/api/admin/marketplace-usage/route.ts';

const origin='https://admin.example',backend='https://project.example',token='a'.repeat(64);
const init={authorization:'Bearer simulated', 'content-type':'application/json', origin};
const payload={action:'stop',provider:'apish'};
const submit=(body=payload,headers=init)=>POST(new Request(origin+'/api/admin/marketplace-usage',{
  method:'POST',headers,body:JSON.stringify(body),
}));
let profile={role:'staff',is_active:true};
let grant=false,internal=0;
const original=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
  assert.equal(opts.redirect,'error');
  if (url==='http://127.0.0.1:4173/internal/usage') {
    internal++;
    assert.equal(opts.headers['x-cs-operator'],token);
    assert.equal(opts.headers.authorization,undefined);
    assert.deepEqual(JSON.parse(opts.body),payload);
    return Response.json({budgets:[],availability:[],unexpectedSecret:token});
  }
  assert.ok(url.startsWith(backend+'/'));
  assert.equal(opts.headers.authorization,init.authorization);
  assert.equal(opts.headers['x-cs-operator'],undefined);
  if(url.endsWith('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-000000000001'});
  if(url.includes('/profiles?'))return Response.json([profile]);
  if(url.includes('/staff_profiles?'))return Response.json([{role:'operations_director'}]);
  if(url.includes('/permissions?'))return Response.json(grant?[{permission:'manage_roles'}]:[]);
  throw Error('Unexpected URL');
};
try{
  Object.assign(process.env,{CS_CONTROL_TOKEN:'',CS_CONTROL_PORT:'4173',NEXT_PUBLIC_SUPABASE_URL:backend,
    NEXT_PUBLIC_SUPABASE_ANON_KEY:'fixture',CS_SIFALO_STAGING:'false',CS_WALLET_STAGING:'false'});
  assert.equal((await submit()).status,503);
  process.env.CS_CONTROL_TOKEN=token;
  assert.equal((await submit(payload,{...init,origin:'https://othersite.invalid'})).status,403);
  assert.equal((await submit(payload,{...init,authorization:''})).status,403);
  assert.equal((await submit({action:'grant',provider:'apish'})).status,400);
  assert.equal((await submit()).status,403);
  grant=true;
  profile.is_active=false;
  assert.equal((await submit()).status,403);
  profile={role:'customer',is_active:true};
  assert.equal((await submit()).status,403);
  assert.equal(internal,0);
  profile.role='staff';
  const pass=await submit();
  assert.equal(pass.status,200);
  assert.deepEqual(await pass.json(), {budgets:[],availability:[],sifalo:{sandbox:false,walletSandbox:false}});
  profile.role='super_admin';grant=false;
  assert.equal((await submit()).status,200);
  assert.equal(internal,2);
  console.log('Passed configuration, identity, role, grant, origin, scope and response tests.');
} finally{globalThis.fetch=original;}
