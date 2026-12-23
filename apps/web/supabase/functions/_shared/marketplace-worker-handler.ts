type Provider = "apish" | "apify";
type Deps = { token: () => string | undefined; read: (provider: Provider) => Promise<unknown> };
function sameBearer(actual: string, expected: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(actual) || !/^[a-f0-9]{64}$/.test(expected)) return false;
  let difference=0;
  for(let i=0;i<64;i++) difference |= actual.charCodeAt(i)^expected.charCodeAt(i);
  return difference===0;
}
export function createMarketplaceWorkerHandler(deps: Deps) {
  return async (req: Request): Promise<Response> => {
    const json=(status:number,data:unknown)=>new Response(JSON.stringify(data),{
      status,headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}
    });
    // No CORS. A browser or cross-origin request must never receive credentials.
    const token = req.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] || "";
    if (req.method!=="POST" || req.headers.has("origin") || req.headers.has("cookie") ||
      req.headers.has("sec-fetch-site") || !sameBearer(token,deps.token() || ""))return json(404,{error:"missing"});
    // Fixed output; no arbitrary provider, URL or vault identifier from request.
    try {
      const [apish,apify] = await Promise.all([deps.read("apish"),deps.read("apify")]);
      const valid=(v:unknown)=>v===null || (typeof v==="string"&&v.length<=4096&&v.length>=10);
      if(!valid(apish)||!valid(apify))return json(503,{error:"unavailable"});
      return json(200,{apish,apify});
    }catch{return json(503,{error:"unavailable"});}
  };
}
