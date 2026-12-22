// This route belongs to the authenticated Mission Control. Neither provider
// secrets nor the private loopback credential ever travel to the browser.
export const runtime = "nodejs";
const json = (status: number, data: unknown) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function authorize(authorization: string, origin: string, key: string) {
  // Run every lookup as the requester under the existing row policies.
  const read = async (path: string) => {
    const response = await fetch(origin + path, {
      headers: { authorization, apikey: key }, cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(5000),
    });
    return response.ok ? response.json() : null;
  };
  const user = await read("/auth/v1/user");
  if (!user || typeof user.id !== "string" || !/^[\da-f-]{36}$/i.test(user.id)) return false;
  const profiles = await read("/rest/v1/profiles?select=role,is_active&id=eq." + user.id);
  if (!Array.isArray(profiles) || profiles.length !== 1 || profiles[0].is_active !== true) return false;
  if (profiles[0].role === "super_admin") return true;
  if (profiles[0].role !== "staff") return false;
  const staff = await read("/rest/v1/staff_profiles?select=role,is_super_admin&user_id=eq." + user.id);
  if (!Array.isArray(staff) || staff.length !== 1) return false;
  const role = staff[0].role;
  if (staff[0].is_super_admin === true || role === "super_admin") return true;
  if (typeof role !== "string" || !/^[a-z_]{1,64}$/.test(role)) return false;
  const grants = await read("/rest/v1/permissions?select=permission&permission=eq.manage_roles&role=eq." + role);
  return Array.isArray(grants) && grants.some(grant => grant.permission === "manage_roles");
}

export async function POST(request: Request) {
  const auth = request.headers.get("authorization") || "";
  const origin = request.headers.get("origin");
  if (!/^Bearer [^\s,]{8,8192}$/.test(auth) || !origin || origin !== new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return json(403, { error: "staff_only" });
  }
  const control = process.env.CS_CONTROL_TOKEN || "";
  const port = Number(process.env.CS_CONTROL_PORT || 4173);
  const backend = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!/^[0-9a-f]{64}$/.test(control) || !Number.isInteger(port) || port < 1024 || port > 65535 ||
      !/^https:\/\/[a-z0-9.-]+$/i.test(backend) || !key) return json(503, { error: "setup_required" });
  const body = await request.json().catch(() => null);
  if (!(body?.action === "read" || (body?.action === "stop" && ["apish", "apify"].includes(body.provider)))) {
    return json(400, { error: "bad_action" });
  }
  try {
    if (!await authorize(auth, backend, key)) return json(403, { error: "staff_only" });
    const res = await fetch("http://127.0.0.1:" + port + "/internal/usage", {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", "x-cs-operator": control },
      body: JSON.stringify(body.action === "read" ? {action:"read"} : {action:"stop",provider:body.provider}),
    });
    if (!res.ok) throw Error();
    const { budgets, availability } = await res.json();
    if (!Array.isArray(budgets) || !Array.isArray(availability)) throw Error();
    const sandbox = process.env.CS_SIFALO_STAGING === "true" &&
      Boolean(process.env.CS_SIFALO_USER && process.env.CS_SIFALO_KEY && process.env.CS_SIFALO_WEBHOOK_SECRET);
    const walletSandbox = sandbox && process.env.CS_WALLET_STAGING === "true" &&
      (process.env.CS_WALLET_BINDING_SECRET?.length ?? 0) >= 32;
    return json(200, { budgets, availability, sifalo:{sandbox,walletSandbox} });
  } catch {
    return json(503, { error: "controls_unavailable" });
  }
}
