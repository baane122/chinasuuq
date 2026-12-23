export type Provider = "apish" | "apify";
type Status = { provider: Provider; configured: boolean; updated_at: string | null };
type Access = { ok: true; userId: string; canManage: boolean } | { ok: false; status: number; error: string };
type Dependencies = {
  authorize: (req: Request) => Promise<Access>;
  readStatus: () => Promise<unknown>;
  save: (provider: Provider, key: string, actor: string) => Promise<unknown>;
  allowedOrigins: readonly string[];
};

const known = (v: unknown): v is Provider => v === "apish" || v === "apify";
function safeInput(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= 10 && text.length <= 4096 &&
    !/[\s\u0000-\u001f\u007f*•]/.test(text) && !text.includes("...") ? text : null;
}

function safeRows(value: unknown): Status[] {
  if (!Array.isArray(value)) throw new Error("unexpected_rows");
  return value.map((row) => {
    if (!row || !known(row.provider) || typeof row.configured !== "boolean") throw new Error("unexpected_row");
    return {
      provider: row.provider, configured: row.configured,
      updated_at: typeof row.updated_at === "string" && Number.isFinite(Date.parse(row.updated_at))
        ? new Date(row.updated_at).toISOString() : null
    };
  });
}

export function createMarketplaceCredentialHandler(deps: Dependencies) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("origin");
    const allowed = !origin || deps.allowedOrigins.includes(origin);
    const headers: Record<string,string> = { "Content-Type": "application/json", "Cache-Control":"private, no-store", "Vary":"Origin" };
    if (origin && allowed) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Headers"] = "authorization, x-client-info, apikey, content-type";
      headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    }
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers });
    if (!allowed) return json(403,{ok:false,error:"origin_not_allowed"});
    if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
    if (req.method !== "GET" && req.method !== "POST") return json(405,{ok:false,error:"method_not_allowed"});
    try {
      const access = await deps.authorize(req);
      if (!access.ok) return json(access.status,{ok:false,error:access.error});
      if (req.method === "GET") {
        const rows = safeRows(await deps.readStatus());
        if (rows.length !== 2 || new Set(rows.map(row=>row.provider)).size !== 2) throw new Error("unexpected_status");
        return json(200,{ok:true,can_manage:access.canManage,providers:rows,activation:"manual_gateway_setup_required"});
      }
      if (!access.canManage) return json(403,{ok:false,error:"manage_roles_required"});
      if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return json(415,{ok:false,error:"json_required"});
      // Do not accept unlimited request bodies; the product only needs up to 4 KiB of text.
      const reader = req.body?.getReader();
      if (!reader) return json(400,{ok:false,error:"invalid_input"});
      const decoder = new TextDecoder(); let bytes=0, raw="";
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 24576) { await reader.cancel(); return json(413,{ok:false,error:"invalid_input"}); }
        raw += decoder.decode(chunk.value,{stream:true});
      }
      raw += decoder.decode();
      let data: unknown;
      try { data = JSON.parse(raw); } catch { return json(400,{ok:false,error:"invalid_input"}); }
      raw = "";
      if (!data || typeof data !== "object" || Array.isArray(data)) return json(400,{ok:false,error:"invalid_input"});
      const input = data as Record<string,unknown>;
      if (Object.keys(input).length !== 2 || !known(input.provider) || !("api_key" in input))
        return json(422,{ok:false,error:"invalid_input"});
      const key = safeInput(input.api_key);
      if (!key) return json(422,{ok:false,error:"invalid_key"});
      const rows = safeRows(await deps.save(input.provider,key,access.userId));
      if (rows.length !== 1 || rows[0].provider !== input.provider || !rows[0].configured) throw new Error("unexpected_save");
      // Do not echo the request or any returned unexpected fields.
      return json(200,{ok:true,can_manage:true,providers:rows,activation:"manual_gateway_setup_required"});
    } catch {
      return json(503,{ok:false,error:"credential_store_unavailable"});
    }
  };
}
