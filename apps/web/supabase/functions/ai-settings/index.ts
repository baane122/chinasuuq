import {createClient} from 'jsr:@supabase/supabase-js@2';
import {corsHeaders} from '../_shared/cors.ts';
import {credentialAccess,cleanEndpoint,cleanSecret,endpointApproved} from '../_shared/ai-credentials-access.ts';
const TASKS=['copilot','translation','vision','extraction','image'];
const fields='base_url,model,api_key,is_configured,updated_at';
const headers={...corsHeaders,'Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS','Cache-Control':'private, no-store'};
const json=(status:number,body:unknown)=>Response.json(body,{status,headers});
const fail=(status:number,error:string)=>json(status,{ok:false,error});
function view(row:any){const configured=Boolean(row?.is_configured&&row?.api_key&&row?.base_url&&row?.model);return {base_url:row?.base_url||'',model:row?.model||'',is_configured:configured,configured,has_api_key:Boolean(row?.api_key),api_key_masked:row?.api_key?'••••••••':'',updated_at:row?.updated_at||null};}
export async function handler(req:Request){
  if(req.method==='OPTIONS')return new Response('ok',{headers});
  if(!['GET','POST','DELETE'].includes(req.method))return fail(405,'method_not_allowed');
  const access=await credentialAccess(req);if(!access.ok)return fail(access.status,access.error);
  if(req.method!=='GET'&&!access.canManage)return fail(403,'manage_roles_required');
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  try{
    const url=new URL(req.url);const queryTask=url.searchParams.get('task');
    if(queryTask!==null&&!TASKS.includes(queryTask))return fail(422,'invalid_task');
    if(req.method==='GET'){
      if(queryTask){const {data,error}=await db.from('ai_provider_tasks').select(fields).eq('task',queryTask).maybeSingle();if(error)return fail(503,'settings_read_failed');return json(200,{ok:true,secure_key_editor:true,can_manage:access.canManage,override:Boolean(data?.is_configured&&data.api_key),...view(data)});}
      const [global,tasks]=await Promise.all([db.from('ai_provider_config').select(fields).eq('id',1).maybeSingle(),db.from('ai_provider_tasks').select('task,'+fields)]);
      if(global.error||tasks.error)return fail(503,'settings_read_failed');
      return json(200,{ok:true,secure_key_editor:true,can_manage:access.canManage,...view(global.data),tasks:(tasks.data||[]).map(row=>({task:row.task,...view(row)}))});
    }
    if(req.method==='DELETE'){
      if(!queryTask)return fail(422,'task_required');const {error}=await db.from('ai_provider_tasks').delete().eq('task',queryTask);return error?fail(503,'settings_write_failed'):json(200,{ok:true,message:'removed',task:queryTask});
    }
    const body=await req.json().catch(()=>null);if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'invalid_body');
    const task=body.task;if(task!==undefined&&(typeof task!=='string'||!TASKS.includes(task)))return fail(422,'invalid_task');
    const endpoint=cleanEndpoint(body.base_url);const model=typeof body.model==='string'?body.model.trim():'';if(!endpoint||!model||model.length>200||/[\u0000-\u001f\u007f]/.test(model))return fail(422,'invalid_endpoint_or_model');
    const raw=body.api_key;if(raw!==undefined&&typeof raw!=='string')return fail(422,'invalid_api_key');
    const hasNew=typeof raw==='string'&&raw.trim()!=='';const newKey=hasNew?cleanSecret(raw):null;if(hasNew&&!newKey)return fail(422,'invalid_api_key');
    const table=task?'ai_provider_tasks':'ai_provider_config',column=task?'task':'id',id=task||1;
    const old=await db.from(table).select(fields).eq(column,id).maybeSingle();if(old.error)return fail(503,'settings_read_failed');
    if(!hasNew&&(!old.data?.api_key||!old.data.is_configured))return fail(422,'api_key_required');
    if(!hasNew&&cleanEndpoint(old.data?.base_url)!==endpoint)return fail(422,'api_key_required_for_changed_endpoint');
    const savedGlobal=task?await db.from('ai_provider_config').select('base_url,is_configured').eq('id',1).maybeSingle():old;
    if(savedGlobal.error)return fail(503,'settings_read_failed');
    if(!endpointApproved(endpoint,[old.data?.is_configured?old.data.base_url:null,savedGlobal.data?.is_configured?savedGlobal.data.base_url:null]))return fail(422,'provider_endpoint_not_approved');
    const values={base_url:endpoint,model,is_configured:true,updated_by:access.userId,updated_at:new Date().toISOString(),...(newKey?{api_key:newKey}:{})};
    const write=old.data?db.from(table).update(values).eq(column,id).eq('updated_at',old.data.updated_at):db.from(table).insert({...values,[column]:id});
    const saved=await write.select(column).maybeSingle();if(saved.error?.code==='23505'||(!saved.error&&!saved.data))return fail(409,'settings_changed_reload');if(saved.error)return fail(503,'settings_write_failed');
    return json(200,{ok:true,message:'saved',...(task?{task}:{})});
  }catch{return fail(503,'settings_unavailable');}
}
Deno.serve(req=>handler(req));
