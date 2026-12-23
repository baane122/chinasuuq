import { createClient } from "jsr:@supabase/supabase-js@2";
import { credentialAccess } from "../_shared/ai-credentials-access.ts";
import { createMarketplaceCredentialHandler } from "../_shared/marketplace-key-handler.ts";

function server() {
  return createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{
    auth:{persistSession:false,autoRefreshToken:false}
  });
}

const allowedOrigins = ["https://chinasuuq.com","https://www.chinasuuq.com",
  ...(Deno.env.get("CS_SETTINGS_ALLOWED_ORIGINS") || "").split(",").map(v=>v.trim()).filter(Boolean)];
export const handler = createMarketplaceCredentialHandler({
  authorize:credentialAccess,
  allowedOrigins,
  async readStatus() {
    const {data,error}=await server().rpc("marketplace_credentials_status");
    if(error) throw new Error("status_failed");
    return data;
  },
  async save(provider,key,actor) {
    const {data,error}=await server().rpc("marketplace_credential_save",{p_provider:provider,p_key:key,p_actor:actor});
    if(error) throw new Error("save_failed");
    return data;
  }
});
Deno.serve(handler);
