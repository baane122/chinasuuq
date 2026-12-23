import { test, expect } from "./export-fixture";

const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
  role: "authenticated", user_metadata: { full_name: "Example staff" } };
test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "Only runs with the isolated export");
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now()/1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  await page.route("https://*.supabase.co/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const role = "super_admin";
    const json = path.endsWith("/auth_context") ? { role, is_staff: true, is_super_admin: true, active: true, authenticated: true }
      : path.includes("/auth/v1/user") ? user : path.endsWith("/profiles") ? { role } : [];
    return route.fulfill({ json, headers: { "content-range": "*/0", "access-control-expose-headers": "content-range" } });
  });
  await page.setViewportSize({ width: 390, height: 824 });
});
test("briefing requires selection and shares aggregate only; provider denial remains explicit", async ({ page }) => {
  const payloads: unknown[] = [];
  await page.route("**/rest/v1/warehouse_packages?*", route => route.fulfill({json:[
    {id:"private-id-a", barcode:"BOX-A", status:"received", weight_kg:2},
    {id:"private-id-b", barcode:"BOX-B", status:"shipped", weight_kg:19},
  ]}));
  await page.route("**/functions/v1/ai-proxy", route => {
    payloads.push(route.request().postDataJSON());
    return route.fulfill(payloads.length === 1
      ? {json:{ok:true,content:"Synthetic briefing response"}}
      : {status:403,json:{ok:false,error:"staff_required"}});
  });
  await page.goto("/admin/ai/");
  await page.getByRole("button", {name:"Warehouse packages",exact:true}).click();
  const generate = page.getByRole("button", {name:"Generate briefing"});
  await expect(generate).toBeDisabled();
  await page.getByRole("checkbox", {name:"BOX-A received"}).check();
  await page.getByText("Preview exact aggregate sent (1 selected)").click();
  await expect(page.getByText(/"total": 2/)).toBeVisible();
  await generate.click();
  await expect(page.getByText("Synthetic briefing response")).toBeVisible();
  const prompt = (payloads[0] as { messages: { content: string }[] }).messages[1].content;
  expect(prompt).toContain('"records":1');
  expect(prompt).not.toMatch(/BOX-|private-id|shipped|19/);
  await generate.click();
  await expect(page.getByRole("alert").filter({hasText:/Staff authorization is required/})).toBeVisible();
  await page.unroute("**/functions/v1/ai-proxy");
  await page.route("**/functions/v1/ai-proxy", route => route.abort("internetdisconnected"));
  await generate.click();
  await expect(page.getByRole("alert").filter({hasText:/check your connection/})).toBeVisible();
});
