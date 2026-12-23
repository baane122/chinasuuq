// Synthetic server handler tests. No network or provider account is accessed.
import { build } from "esbuild";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const dir=await mkdtemp(path.join(tmpdir(),"cs-key-tests-"));
let ctx={role:"super_admin",is_super_admin:true,active:true,is_staff:true,authenticated:true},grants=[],session=true,providerCalls=0,writes=0;
const fakeKey="syntheticKey12345";
let globalRow={id:1,base_url:"https://api.openai.com/v1",model:"test-model",api_key:fakeKey,is_configured:true,updated_at:"2026-12-22T00:00:00Z"};
const tasks=[];
function query(table){
 const eqs={};let op="read",payload;let selected="";const match=()=>table==="ai_provider_config"?(globalRow?[globalRow]:[]):tasks;
 const filtered=()=>match().filter(r=>Object.keys(eqs).every(k=>r[k]===eqs[k]));
 const result=()=>{if(table==="permissions")return {data:grants,error:null};if(op==="read")return {data:filtered(),error:null};
 if(op==="update"){const row=filtered()[0];if(!row)return {data:[],error:null};Object.assign(row,payload);writes++;return {data:[row],error:null};}
 if(op==="insert"){writes++;if(table==="ai_provider_config")globalRow={...payload};else tasks.push({...payload});return {data:[payload],error:null};}
 if(op==="delete"){writes++;return {data:[],error:null};}return {data:[],error:null};};
 const q={select(x){selected=x;return q},eq(k,v){eqs[k]=v;return q},limit(){return q},update(v){op="update";payload=v;return q},insert(v){op="insert";payload=v;return q},delete(){op="delete";return q},async maybeSingle(){const x=result();return {data:x.data[0]??null,error:x.error}},then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}};return q;
}
globalThis.Deno={env:{get:(k)=>k==="SUPABASE_SERVICE_ROLE_KEY"?"service":k==="SUPABASE_ANON_KEY"?"anon":k==="SUPABASE_URL"?"https://test.invalid":""},serve:()=>{}};
globalThis.__csClient=key=>key==="service"?{from:query}:{auth:{getUser:async()=>session?{data:{user:{id:"staff1"}},error:null}:{data:null,error:{status:401}}},rpc:async()=>({data:ctx,error:null}),from:query};
globalThis.fetch=async (url,init)=>{providerCalls++;assert.equal(url,"https://api.openai.com/v1/models");assert.equal(init.method,"GET");assert.equal(init.redirect,"error");return Response.json({data:[{id:"test-model"}]})};
async function importHandler(name){const result=await build({entryPoints:["supabase/functions/"+name+"/index.ts"],bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"mock-supabase",setup(b){b.onResolve({filter:/^jsr:@supabase\/supabase-js@2$/},()=>({path:"supabase",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export const createClient = (_url,key) => globalThis.__csClient(key);",loader:"js"}))}}]});
 const f=path.join(dir,name+".mjs");await writeFile(f,result.outputFiles[0].text);return (await import(f)).handler;
}
const settings=await importHandler("ai-settings"), test=await importHandler("ai-test-connection");
const req=(method,body,token=true)=>new Request("https://test.invalid/functions/v1/ai-settings",{method,headers:{...(token?{Authorization:"Bearer valid-token"}:{}),"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
try {
 let r=await settings(req("GET",null,false));assert.equal(r.status,401);
 r=await settings(req("GET"));const meta=await r.json();assert.equal(meta.can_manage,true);assert.equal(meta.secure_key_editor,true);assert(!JSON.stringify(meta).includes(fakeKey));assert(!JSON.stringify(meta).includes(fakeKey.slice(0,4)));assert.equal(writes,0);
 ctx={role:"staff",staff_role:"warehouse_staff",active:true,is_staff:true,authenticated:true,is_super_admin:false};grants=[];
 r=await settings(req("POST",{base_url:"https://api.openai.com/v1",model:"test-model",api_key:"new-synthetic-key"}));assert.equal(r.status,403);
 r=await test(req("POST",{model:"test-model"}));assert.equal(r.status,403);assert.equal(providerCalls,0);
 grants=[{permission:"manage_roles"}];ctx.active=false;r=await settings(req("POST",{base_url:"https://api.openai.com/v1",model:"test-model",api_key:"new-synthetic-key"}));assert.equal(r.status,403);ctx.active=true;
 r=await settings(req("POST",{base_url:"https://api.openai.com/v1",model:"test-model"}));assert.equal(r.status,200);assert.equal(globalRow.api_key,fakeKey);assert.equal(writes,1);
 r=await settings(req("POST",{base_url:"https://api.openai.com/v2",model:"test-model"}));assert.equal(r.status,422);assert.equal(writes,1);
 r=await settings(req("POST",{base_url:"https://invalid.example/v1",model:"test-model",api_key:"new-synthetic-key"}));assert.equal(r.status,422);assert.equal(writes,1);
 r=await test(req("POST",{base_url:"https://api.openai.com/v2",model:"test-model"}));assert.equal(r.status,422);assert.equal(providerCalls,0);
 r=await test(req("POST",{base_url:"https://api.openai.com/v1",model:"test-model"}));assert.equal((await r.json()).ok,true);assert.equal(providerCalls,1);
 globalRow=null;r=await settings(req("GET"));const blank=await r.json();assert.equal(blank.is_configured,false);assert.equal(blank.can_manage,true);
 r=await settings(req("POST",{base_url:"https://api.openai.com/v1",model:"new-model",api_key:"synthetic-new-key"}));assert.equal(r.status,200);assert.equal(writes,2);
 console.log("PASS: unauthorized/ordinary/inactive staff rejected, authorized manager writes and metadata read tested, stored key never echoed or redirected, explicit model test only, first configuration supported.");
}finally{await rm(dir,{recursive:true,force:true})}
