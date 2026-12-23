import { createClient } from "jsr:@supabase/supabase-js@2";
import { createMarketplaceWorkerHandler } from "../_shared/marketplace-worker-handler.ts";
export const handler=createMarketplaceWorkerHandler({
  token:()=>Deno.env.get("CS_VAULT_WORKER_TOKEN"),
  async read(provider) {
    const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{
      auth:{persistSession:false,autoRefreshToken:false}
    });
    const {data,error}=await client.rpc("marketplace_worker_credential",{p_provider:provider});
    if(error)throw new Error("credential_unavailable");
    return data;
  }
});
Deno.serve(handler);
