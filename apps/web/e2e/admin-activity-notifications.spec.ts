import { test, expect } from "./export-fixture";

const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid", role: "authenticated", user_metadata: { full_name: "Example staff" } };
const id = "00000000-0000-0000-0000-000000000002";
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

test("activity time filter and reset preserve minimal audit projection", async ({page}) => {
  const queries: URLSearchParams[] = [];
  await page.route("**/rest/v1/admin_audit_log**", route => {
    queries.push(new URL(route.request().url()).searchParams);
    return route.fulfill({json: [{ id, entity: "orders", actor_email: "staff@example.invalid", action: "update", entity_id: id, created_at: new Date().toISOString() }]});
  });
  await page.goto("/admin/activity/");
  await expect(page.getByText("Events on this page")).toBeVisible();
  await page.getByLabel("Time range").selectOption("7");
  await expect.poll(() => queries.at(-1)?.get("created_at")).toMatch(/^gte\./);
  await page.getByRole("button", {name:"Clear filters"}).click();
  await expect.poll(() => queries.at(-1)?.get("created_at")).toBeNull();
  expect(queries.every(query => query.get("select") === "id,created_at,actor_email,action,entity,entity_id")).toBe(true);
});

test("history filter and copy draft never send or reuse the original audience", async ({page}) => {
  const writes: string[] = [];
  await page.route("**/rest/v1/notifications**", route => {
    if (route.request().method() === "HEAD") return route.fulfill({status:200,headers:{"content-range":"*/2","access-control-expose-headers":"content-range"}});
    if (route.request().method() !== "GET") {
      writes.push(route.request().method());
      return route.fulfill({status: 403, json:{message:"Offline test blocks writes"}});
    }
    return route.fulfill({json:[
      {id, title:"Shipment ready", body:"Your package has arrived.", type:"shipment", created_at:"2026-12-20T10:00:00Z", data:{broadcast_id:id, audience:"All customers"}, created_by:user.id},
      {id:"other", title:"Holiday sale", body:"Synthetic promotion.", type:"promotion", created_at:"2026-12-19T10:00:00Z", data:null},
    ]});
  });
  await page.goto("/admin/notifications/");
  await expect(page.getByText("Holiday sale", {exact:true})).toBeVisible();
  await page.getByLabel("Filter notification type").selectOption("shipment");
  await expect(page.getByText("Holiday sale", {exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Copy to draft"}).click();
  await expect(page.getByPlaceholder("e.g. Eid promotion is live")).toHaveValue("Shipment ready");
  await expect(page.getByText(/Audience: Choose a customer/)).toBeVisible();
  await expect(page.getByRole("button", {name:"Send notification"})).toBeDisabled();
  expect(writes).toEqual([]);
});
