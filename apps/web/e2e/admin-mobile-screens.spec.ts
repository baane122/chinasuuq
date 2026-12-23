import { expect, test } from "./export-fixture";

test("staff preview the app feed, confirm a pin and remove it without changing product details", async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "Requires a mocked staff session and isolated export");
  const user = {
    id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
    role: "authenticated", user_metadata: { full_name: "Example staff" },
  };
  const product = {
    id: "00000000-0000-0000-0000-000000000002", title_english: "Blue bag", title_somali: "Boorso buluug ah",
    status: "active", stock_status: "in_stock", marketplace: "1688", images: [], sales_count: 3,
    price_cny_min: 70, price_usd_estimated: 120, attributes: { colour: "blue" } as Record<string, unknown>,
  };
  const writes: Record<string, unknown>[] = [];
  const windows: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now()/1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  await page.route("https://*.supabase.co/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.split("/").pop();
    const role = "super_admin";
    let json: unknown = [];
    if (name === "auth_context") json = { role, is_staff: true, is_super_admin: true, active: true, authenticated: true };
    if (name === "user") json = user;
    if (name === "profiles") json = { role };
    if (name === "fx_rates") json = { cny_per_usd: 7 };
    if (name === "fn_trending_products") windows.push(request.postDataJSON());
    if (name === "source_products") {
      if (request.method() === "PATCH") {
        expect(url.searchParams.get("id")).toBe("eq." + product.id);
        const payload = request.postDataJSON();
        writes.push(payload);
        product.attributes = payload.attributes;
        json = [{ id: product.id }];
      } else if (url.searchParams.get("select") === "attributes") json = { attributes: product.attributes };
      else json = url.search.includes("_curation") && !product.attributes._curation ? [] : [product];
    }
    return route.fulfill({ json, headers: {
      "content-range": "*/" + (Array.isArray(json) ? json.length : 1), "access-control-expose-headers": "content-range",
    } });
  });

  await page.goto("/admin/trending/?limit=2&window=30");
  const panel = page.getByRole("region", { name: "Mobile screens" });
  await expect(panel.getByText("$10.00", { exact: true })).toBeVisible();
  await expect(panel.getByText("Popular on the Chinese marketplaces", { exact: true })).toBeVisible();
  await expect(panel.getByLabel("Preview feed mix")).toContainText("Source sales");
  await expect(panel.getByText(/0 staff picks · 0 activity ranked · 1 source-market sales · 19 unfilled/)).toBeVisible();
  expect(windows.length).toBeGreaterThan(0);
  expect(windows.every(row => row.p_days === 7 && row.p_limit === 20)).toBe(true);
  await panel.getByRole("button", { name: "Soomaali" }).click();
  await panel.getByRole("button", { name: "Browse", exact: true }).click();
  await panel.getByLabel("Search active products").fill("buluug");
  const add = panel.getByRole("button", { name: "Pin Boorso buluug ah" });
  await expect(add).toBeEnabled();
  await add.click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(writes).toHaveLength(0);
  await add.click();
  await page.getByRole("dialog").getByRole("button", { name: "Pin product" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await panel.getByRole("button", { name: "Home", exact: true }).click();
  await expect(panel.getByText("Waxa kuu soo xulnay")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ attributes: { colour: "blue", _curation: { featured: true, rank: 1 } } });
  await panel.getByRole("button", { name: "Unpin Boorso buluug ah" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Unpin" }).click();
  await expect(panel.getByText("Caan ka ah suuqyada Shiinaha")).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1].attributes).toEqual({ colour: "blue" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
