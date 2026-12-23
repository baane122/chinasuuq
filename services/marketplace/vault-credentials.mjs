// Private persistent Node process only. Keys remain in memory and never appear
// in search, status or browser responses. Saving in the admin does not reload
// or start this process. Explicit operator opt-in and restart required.
export async function withVaultCredentials(settings,env=process.env,fetcher=globalThis.fetch) {
  if(env.CS_VAULT_KEYS_ENABLED !== 'true')return settings;
  const url=env.CS_VAULT_WORKER_URL;
  const token=env.CS_VAULT_WORKER_TOKEN;
  // Fixed project host: do not forward worker credential to an arbitrary URL.
  if(url!=='https://athkmrvsaijwgsyvwrbp.supabase.co/functions/v1/marketplace-worker-keys' || !/^[a-f0-9]{64}$/.test(token||''))throw new Error('Vault worker setup required');
  try {
    const res=await fetcher(url,{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'
    });
    if(!res.ok)throw new Error();
    const data=await res.json();
    const valid=v=>v===null||(typeof v==='string'&&v.length>=10&&v.length<=4096);
    if(!data||typeof data!=='object'||!valid(data.apish)||!valid(data.apify))throw new Error();
    // The operator explicitly selected vault mode, so no stale env fallback.
    // All market rights, photo rights, spending budgets and token gates remain
    // unchanged (the caller retains the existing settings object).
    return {...settings,apishKey:data.apish??undefined,apifyToken:data.apify??undefined};
  }catch{throw new Error('Vault worker credentials unavailable');}
}
