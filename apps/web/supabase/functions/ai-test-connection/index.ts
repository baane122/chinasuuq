import {createClient} from 'jsr:@supabase/supabase-js@2';
import {corsHeaders} from '../_shared/cors.ts';
import {credentialAccess,cleanEndpoint,cleanSecret,endpointApproved} from '../_shared/ai-credentials-access.ts';
const TASKS=['copilot','translation','vision','extraction','image'];
const json=(status:number,body:unknown)=>Response.json(body,{status,headers:{...corsHeaders,'Cache-Control':'private, no-store'}});
const fail=(status:number,error:string,extra:Record<string,unknown>={})=>json(status,{ok:false,error,...extra});
async function smallJson(response:Response):Promise<any>{
 const reader=response.body?.getReader();if(!reader)throw Error('invalid_response');
 const decoder=new TextDecoder();let bytes=0,text='';try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>1048576){await reader.cancel();throw Error('response_limit');}text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}finally{reader.releaseLock();}
}
export async function handler(req:Request){
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeaders});if(req.method!=='POST')return fail(405,'method_not_allowed');
 const access=await credentialAccess(req);if(!access.ok)return fail(access.status,access.error);if(!access.canManage)return fail(403,'manage_roles_required');
 try{
  const body=await req.json().catch(()=>null);if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'invalid_body');
  const task=body.task;if(task!==undefined&&(typeof task!=='string'||!TASKS.includes(task)))return fail(422,'invalid_task');
  for(const field of ['base_url','model','api_key'])if(body[field]!==undefined&&typeof body[field]!=='string')return fail(422,'invalid_fields');
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  const fields='base_url,model,api_key,is_configured';
  const global=await db.from('ai_provider_config').select(fields).eq('id',1).maybeSingle();if(global.error)return fail(503,'settings_read_failed');
  const local=task?await db.from('ai_provider_tasks').select(fields).eq('task',task).maybeSingle():{data:null,error:null};if(local.error)return fail(503,'settings_read_failed');
  const stored=local.data?.is_configured&&local.data?.api_key?local.data:global.data?.is_configured&&global.data?.api_key?global.data:null;
  const base=cleanEndpoint(body.base_url?.trim()||stored?.base_url);const model=(body.model?.trim()||stored?.model||'').trim();
  if(!base||!model||model.length>200||/[\u0000-\u001f\u007f]/.test(model))return fail(422,'invalid_endpoint_or_model');
  const hasNew=typeof body.api_key==='string'&&body.api_key.trim()!=='';
  let key=hasNew?cleanSecret(body.api_key):null;
  if(hasNew&&!key)return fail(422,'invalid_api_key');
  if(!hasNew){if(!stored?.api_key)return fail(422,'api_key_required');if(cleanEndpoint(stored.base_url)!==base)return fail(422,'api_key_required_for_changed_endpoint');key=stored.api_key;}
  if(!endpointApproved(base,[local.data?.is_configured?local.data.base_url:null,global.data?.is_configured?global.data.base_url:null]))return fail(422,'provider_endpoint_not_approved');
  const response=await fetch(base+'/models',{method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok){await response.body?.cancel().catch(()=>{});return fail(200,response.status===401?'provider_unauthorized':response.status===403?'provider_forbidden':response.status===429?'provider_rate_limited':'provider_http_error',{provider_status:response.status});}
  const data=await smallJson(response);if(!Array.isArray(data?.data))return fail(200,'model_list_unverified');
  const found=data.data.some((entry:any)=>typeof(entry?.id??entry?.name)==='string'&&(entry.id??entry.name).toLowerCase()===model.toLowerCase());
  return json(200,{ok:found,reachable:true,model_found:found,models_available:data.data.length,...(found?{note:'Connection accepted; requested model is listed.'}:{error:'model_not_listed',detail:'Provider responded, but the requested model was not verified.'})});
 }catch(e){return fail(200,(e instanceof Error&&['TimeoutError','AbortError'].includes(e.name))?'provider_timeout':'connection_failed');}
}
Deno.serve(req=>handler(req));
