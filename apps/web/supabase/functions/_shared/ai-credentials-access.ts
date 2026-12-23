import { userClient } from './auth.ts';
import { validateProviderBaseUrl } from './ai-provider.ts';
export type CredentialAccess = { ok: true; userId: string; canManage: boolean } | { ok: false; status: number; error: string };
const deny=(status:number,error:string):CredentialAccess=>({ok:false,status,error});
export async function credentialAccess(req:Request):Promise<CredentialAccess>{
  const client=userClient(req); const token=req.headers.get('Authorization')?.match(/^Bearer ([^\s,]+)$/)?.[1];
  if(!client||!token)return deny(401,'sign_in_required');
  try{
    const {data:u,error:ue}=await client.auth.getUser(token);
    if(ue||!u?.user)return deny(Number(ue?.status)>=500?503:401,'session_unverified');
    const {data:ctx,error:ce}=await client.rpc('auth_context');
    if(ce||!ctx)return deny(503,'permissions_unavailable');
    if(ctx.authenticated!==true||ctx.active!==true||ctx.is_staff!==true)return deny(403,'active_staff_required');
    if(ctx.role==='super_admin'&&ctx.is_super_admin===true)return {ok:true,userId:u.user.id,canManage:true};
    if(ctx.role!=='staff')return deny(403,'active_staff_required');
    if(typeof ctx.staff_role!=='string'||!ctx.staff_role)return {ok:true,userId:u.user.id,canManage:false};
    const {data:g,error:ge}=await client.from('permissions').select('permission').eq('role',ctx.staff_role).eq('permission','manage_roles').limit(1);
    if(ge||!Array.isArray(g))return deny(503,'permissions_unavailable');
    return {ok:true,userId:u.user.id,canManage:g.some(x=>x.permission==='manage_roles')};
  }catch{return deny(503,'permissions_unavailable');}
}
export function cleanEndpoint(value:unknown):string|null{
  if(typeof value!=='string'||value.length>2048||/[\s\u0000-\u001f\u007f]/.test(value.trim()))return null;
  const raw=value.trim().replace(/\/+$/,'');if(!raw||validateProviderBaseUrl(raw))return null;
  try{const u=new URL(raw);if(u.search||u.hash)return null;return u.toString().replace(/\/+$/,'');}catch{return null;}
}
export function cleanSecret(value:unknown):string|null{
  if(typeof value!=='string')return null;const key=value.trim();
  return key.length>=10&&key.length<=4096&&!/[\s\u0000-\u001f\u007f•*]/.test(key)&&!key.includes('...')?key:null;
}
export function endpointApproved(endpoint:string,stored:unknown[]):boolean{
  const approved=['https://api.openai.com/v1','https://api.deepseek.com/v1','https://api.deepseek.com',...(Deno.env.get('CS_AI_APPROVED_ENDPOINTS')||'').split(',')];
  return [...stored,...approved].some(x=>cleanEndpoint(x)===endpoint);
}
