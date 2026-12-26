import { test, expect } from "./export-fixture";

const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
  role: "authenticated", user_metadata: { full_name: "Example staff" } };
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

test("warehouse receives, edits and deletes an audited package on mobile", async ({ page }) => {
  const ops: string[] = [];
  let row: Record<string, unknown> | null = null;
  await page.route("**/rest/v1/warehouse_packages**", r => r.fulfill({ json: row ? [row] : [] }));
  await page.route("**/rest/v1/rpc/admin_mutate", r => {
    const { p_entity, p_op, p_id, p_payload } = r.request().postDataJSON();
    expect(p_entity).toBe("warehouse_packages");
    expect(p_id).toBe(p_op === "insert" ? null : id);
    const before = row;
    row = p_op === "delete" ? null : { ...row, ...p_payload, id };
    ops.push(p_op);
    return r.fulfill({ json: { ok: true, entity: p_entity, op: p_op, id, before, after: row } });
  });
  await page.goto("/admin/warehouse/");
  await page.getByRole("button", { name: "Receive Package" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Barcode/).fill("BOX-101");
  await dialog.getByLabel(/Weight/).fill("-2");
  await dialog.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(page.getByText(/must be positive numbers/)).toBeVisible();
  expect(ops).toHaveLength(0);
  await dialog.getByLabel(/Weight/).fill("4.5");
  await dialog.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(page.getByText("BOX-101", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit package" }).click();
  await dialog.getByLabel(/Barcode/).fill("BOX-102");
  await dialog.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("BOX-102", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete package" }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("BOX-102", { exact: true })).toHaveCount(0);
  expect(ops).toEqual(["insert", "update", "delete"]);
});

test("order draft uses one goods tier, excludes freight and supports an explicit staff amount", async ({ page }) => {
  await page.goto("/admin/orders/?new=1");
  const panel = page.getByRole("dialog", { name: "New order" });
  await panel.getByLabel("Product 1").fill("Basket");
  const input = panel.getByLabel("Unit price");
  await input.fill("275.45");
  await panel.getByLabel("Shipping estimate").fill("500");
  await expect(panel.getByText("Service fee · 8%")).toBeVisible();
  await expect(panel.getByText("$22.04", { exact: true })).toBeVisible();
  await expect(panel.getByText("$297.49", { exact: true })).toBeVisible();
  await expect(panel.getByText("$797.49", { exact: true })).toBeVisible();
  await input.fill("500.01");
  await expect(panel.getByText("Service fee · 6%")).toBeVisible();
  await input.fill("2000.01");
  await expect(panel.getByText("Service fee · 5%")).toBeVisible();
  await panel.getByLabel("Service fee", { exact: true }).fill("0");
  await expect(panel.getByText("Manual fee")).toBeVisible();
  await panel.getByRole("button", { name: /Use 5% on goods/ }).click();
  await expect(panel.getByText("$100.00", { exact: true })).toBeVisible();
});

test("staff create order preserves a rejected draft and retries the same reference", async ({ page }) => {
  const writes: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/profiles?*role=eq.customer*is_active=eq.true*", r => r.fulfill({ json: [{ id, full_name: "Customer sample", city: "Hargeisa" }] }));
  await page.route("**/rest/v1/orders**", r => {
    if (r.request().method() !== "POST") return r.fallback();
    const body = r.request().postDataJSON();
    writes.push(body);
    return r.fulfill(writes.length === 1 ? { status: 403, json: { message: "Rejected draft" } } :
      { status: 201, json: { id, reference: body.reference } });
  });
  await page.goto("/admin/orders/?new=1");
  const panel = page.getByRole("dialog", { name: "New order" });
  await panel.getByLabel("Find customer").fill("sample");
  await panel.getByRole("button", { name: /Customer sample/ }).click();
  await panel.getByLabel("Product 1").fill("Cable");
  await panel.getByLabel("Qty").fill("3");
  await panel.getByLabel("Unit price").fill("11.10");
  await panel.getByLabel("Shipping estimate").fill("2.18");
  await panel.getByLabel("Destination city").fill("Hargeisa");
  const save = panel.getByRole("button", { name: "Create order" });
  await save.click();
  await expect(panel.getByRole("alert")).toContainText("Rejected draft");
  await save.click();
  await expect(panel).toBeHidden();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0]).toMatchObject({ user_id: id, total_usd: 35.48, balance_due_usd: 35.48,
    items: [{ product_name: "Cable", unit_price: 11.1, quantity: 3 }] });
});

test("an unavailable reconciliation service leaves the linked receipt pending", async ({ page }) => {
  const direct: string[] = [];
  await page.route("**/rest/v1/payments**", r => {
    if (r.request().method() === "HEAD") return r.fallback();
    if (r.request().method() !== "GET") direct.push(r.request().method());
    expect(new URL(r.request().url()).searchParams.get("order_id")).toBe("eq." + id);
    return r.fulfill({ json: [{ id, order_id: id, reference: "PAY-101", method: "manual", amount: 50, currency: "USD", status: "pending" }] });
  });
  await page.route("**/functions/v1/payment-reconcile", r => r.fulfill({ status: 404, json: { error: "offline" } }));
  await page.goto("/admin/payments/?order=" + id);
  const status = page.getByLabel("Payment status PAY-101");
  await expect(status).toBeEnabled();
  await status.selectOption("confirmed");
  await expect(page.getByText(/Payment reconciliation is unavailable/)).toBeVisible();
  await expect(status).toHaveValue("pending");
  expect(direct).toEqual([]);
});

test("the date drill-down applies before pagination and bulk changes use a single audited request", async ({ page }) => {
  const writes: unknown[] = [];
  let filters: string[] = [];
  await page.route("**/rest/v1/admin_orders_view**", r => {
    if (r.request().method() !== "GET") return r.fallback();
    filters = new URL(r.request().url()).searchParams.getAll("created_at");
    return r.fulfill({ json: [{ id, reference: "CS-100", status: "pending", payment_status: "pending",
      created_at: "2026-12-12T11:00:00Z", total: 10 }] });
  });
  await page.route("**/rest/v1/rpc/admin_bulk_update", r => {
    writes.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true, entity: "orders", affected: 0 } });
  });
  await page.goto("/admin/orders/?from=2026-12-12&to=2026-12-12");
  await page.getByRole("button", { name: "Select CS-100" }).click();
  expect(filters).toEqual(["gte.2026-12-12T00:00:00.000Z", "lt.2026-12-13T00:00:00.000Z"]);
  await page.getByRole("button", { name: "Bulk Status Update" }).click();
  await page.getByRole("button", { name: "Inspection", exact: true }).click();
  await page.getByRole("button", { name: "Update All" }).click();
  await expect(page.getByText(/Only 0 of 1 orders changed/)).toBeVisible();
  expect(writes).toEqual([expect.objectContaining({ p_entity: "orders", p_ids: [id], p_patch: { status: "inspection" } })]);
});

test("shipment intake stores the chosen order and refuses invalid package counts", async ({ page }) => {
  const writes: unknown[] = [];
  await page.route("**/rest/v1/admin_orders_view**", r => r.fulfill({ json: [{ id, reference: "CS-222" }] }));
  await page.route("**/rest/v1/rpc/admin_mutate", r => {
    writes.push(r.request().postDataJSON());
    return r.fulfill({ json: { ok: true, entity: "shipments", op: "insert", id, after: { id } } });
  });
  await page.goto("/admin/shipments/");
  await page.getByRole("button", { name: "Create Shipment" }).first().click();
  const panel = page.getByRole("dialog", { name: "Create Shipment" });
  await panel.getByLabel("Find order").fill("222");
  await panel.getByRole("button", { name: /CS-222/ }).click();
  await panel.getByLabel(/Reference/).fill("SHP-221");
  await panel.getByLabel(/Origin/).fill("Guangzhou");
  await panel.getByLabel(/Destination/).fill("Mogadishu");
  await panel.locator('[name="total_packages"]').fill("2.5");
  const save = panel.getByRole("button", { name: "Create", exact: true });
  await save.click();
  await expect(page.getByText(/whole package count/)).toBeVisible();
  expect(writes).toHaveLength(0);
  await panel.locator('[name="total_packages"]').fill("3");
  await save.click();
  await expect(panel).toBeHidden();
  expect(writes).toEqual([expect.objectContaining({ p_entity: "shipments", p_op: "insert",
    p_payload: expect.objectContaining({ order_id: id, total_packages: 3, reference: "SHP-221" }) })]);
});

test("activity uses a scoped read without downloading snapshots", async ({ page }) => {
  const queries: URLSearchParams[] = [];
  await page.route("**/rest/v1/admin_audit_log**", r => {
    const search = new URL(r.request().url()).searchParams;
    queries.push(search);
    return r.fulfill({ json: [{ id, entity: "orders", action: "update", entity_id: id,
      actor_email: "example@example.invalid", created_at: "2026-12-11T12:00:00Z" }] });
  });
  await page.goto("/admin/activity/");
  await expect(page.getByText("example@example.invalid")).toBeVisible();
  await page.getByRole("button", { name: "Updated", exact: true }).click();
  await page.getByLabel("Area").selectOption("orders");
  await expect.poll(() => queries.at(-1)?.get("entity")).toBe("eq.orders");
  expect(queries.at(-1)?.get("action")).toBe("eq.update");
  for (const query of queries) {
    expect(query.get("select")).toBe("id,created_at,actor_email,action,entity,entity_id");
  }
});

test("staff without financial or role grants cannot confirm receipts or invite staff", async ({ page }) => {
  await page.route("**/rest/v1/rpc/auth_context", r => r.fulfill({ json: {
    authenticated: true, role: "staff", staff_role: "auditor", active: true, is_staff: true, is_super_admin: false,
  } }));
  await page.route("**/rest/v1/profiles**", r => r.fulfill({ json: { role: "staff" } }));
  await page.route("**/rest/v1/staff_profiles**", r => r.fulfill({ json: [{ id, user_id: user.id,
    role: "auditor", is_super_admin: false, is_active: true, created_at: "2026-12-10" }] }));
  await page.route("**/rest/v1/permissions**", r => r.fulfill({ json: [],
    headers: { "content-range": "*/1", "access-control-expose-headers": "content-range" } }));
  await page.route("**/rest/v1/payments**", r => r.fulfill({ json: [{ id, order_id: id, reference: "PAY-110",
    method: "manual", amount: 50, currency: "USD", status: "pending" }] }));
  await page.goto("/admin/payments/");
  await expect(page.getByLabel("Payment status PAY-110")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Reconcile", exact: true })).toBeDisabled();
  await page.goto("/admin/staff/");
  await expect(page.getByRole("button", { name: "Invite Staff" }).first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Edit staff" })).toBeDisabled();
  await expect(page.getByLabel("Toggle auditor active status")).toBeDisabled();
});

test("saved table settings survive density and column changes, reloads and navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.route("**/rest/v1/admin_orders_view**", r => r.fulfill({ json: [{
    id, reference: "CS-PREFS", status: "pending", payment_status: "pending",
    created_at: "2026-12-12T11:00:00Z", total: 10,
  }] }));
  await page.goto("/admin/orders/");
  const compact = page.getByRole("button", { name: "Compact", exact: true });
  const columns = page.getByRole("button", { name: /^Columns/ });
  const firstColumn = page.getByRole("checkbox", { name: "Order", exact: true });
  await compact.click();
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await columns.click();
  await firstColumn.click();
  await expect(firstColumn).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("tbody td[data-label=Order]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select CS-PREFS" })).toBeVisible();
  await page.reload();
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await columns.click();
  await expect(firstColumn).toHaveAttribute("aria-checked", "false");
  await firstColumn.click();
  await expect(firstColumn).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("tbody td[data-label=Order]")).toHaveText("CS-PREFS");
  await page.keyboard.press("Escape");
  await expect(columns).toBeFocused();
  await page.evaluate(() => {
    for (const key of ["customers", "sourcing-requests"]) {
      localStorage.setItem("chinasuuq.admin.table." + key, JSON.stringify({ density: "compact", hidden: [] }));
    }
  });
  for (const route of ["customers", "sourcing"]) {
    await page.goto("/admin/" + route + "/");
    await expect(compact).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Comfortable", exact: true }).click();
    await expect(compact).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByText(/Something went wrong|Minified React error/)).toHaveCount(0);
  }
});

test("all staff sections fit phone and desktop screens without route errors", async ({ page }) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const sections = ["", "activity", "ai", "customers", "landing", "market-search", "marketplaces", "mobile", "notifications",
    "orders", "payments", "products", "queue", "quotes", "rates", "settings", "shipments",
    "sourcing", "staff", "trending", "warehouse", "whatsapp"];
  for (const width of [320, 1366]) {
    await page.setViewportSize({ width, height: 810 });
    for (const section of sections) {
      const url = section ? "/admin/" + section + "/" : "/admin/";
      await page.goto(url);
      const body = page.locator(".admin-body");
      await expect(body).toBeVisible();
      await expect(body).not.toHaveText("");
      await expect(body).not.toContainText("Something went wrong");
      const excess = await page.locator(".admin-main").evaluate(el => Math.max(
        el.scrollWidth - el.clientWidth,
        document.documentElement.scrollWidth - document.documentElement.clientWidth
      ));
      expect.soft(excess, url + " at " + width).toBeLessThanOrEqual(1);
    }
  }
  expect(errors).toEqual([]);
});

test("Quick access moves a pinned route once and restores its section when unpinned", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin/");
  const nav = page.getByRole("navigation", { name: "Administration" });
  const edit = nav.getByRole("button", { name: "Edit quick access", exact: true });
  const pin = nav.getByRole("button", { name: "Pin Products", exact: true });
  const quick = nav.getByRole("group", { name: "Quick access" });
  const product = { name: "Products", exact: true };
  await edit.click();
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  await nav.getByRole("button", { name: "Done editing quick access" }).click();
  await expect(quick.getByRole("link", product)).toBeVisible();
  await page.reload();
  await expect(quick.getByRole("link", product)).toBeVisible();
  await expect(nav.getByRole("link", product)).toHaveCount(1);
  await edit.click();
  await pin.click();
  await nav.getByRole("button", { name: "Done editing quick access" }).click();
  await expect(quick.getByRole("link", product)).toHaveCount(0);
  await expect(nav.getByRole("group", { name: "Catalog" }).getByRole("link", product)).toBeVisible();
});

test("command search resets its cursor and opens the Somalia collection", async ({ page }) => {
  await page.goto("/admin/");
  const shelf = page.getByRole("region", { name: "Somalia picks" });
  await expect(shelf.getByRole("link", { name: "Browse all" })).toHaveAttribute("href", "/admin/products/?collection=somalia");
  await expect(shelf.locator("a[href*='group=']").first()).toBeVisible();
  const open = page.getByRole("button", { name: "Open command palette" });
  await open.click();
  const search = page.getByRole("combobox", { name: "Search pages and actions" });
  await expect(search).toBeFocused();
  await search.press("ArrowDown");
  await search.fill("Somalia picks");
  await expect(search).toHaveAttribute("aria-activedescendant", "command-item-0");
  await expect(page.getByRole("option", { selected: true })).toHaveText("Somalia picks");
  await search.press("Enter");
  await expect(page).toHaveURL(/products\/?\?collection=somalia/);
});

test("shipping settings protect a failed read and retain stored zero rates", async ({ page }) => {
  const writes: string[] = [];
  let unavailable = true;
  await page.route("**/rest/v1/settings**", route => {
    const req = route.request();
    if (req.method() === "POST") {
      writes.push(req.postDataJSON().value);
      return route.fulfill({ json: [{ key: "shipping_methods" }] });
    }
    if (!req.url().includes("shipping_methods")) return route.fallback();
    if (unavailable) return route.fulfill({ status: 403, json: { message: "Rate read denied" } });
    return route.fulfill({ json: [{ value: [{ id: "air", baseRate: 0, estimatedDays: "4-5 days" }] }] });
  });
  await page.goto("/admin/settings/?tab=shipping");
  const save = page.getByRole("button", { name: "Save Rates", exact: true });
  await expect(save).toBeDisabled();
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  unavailable = false;
  await retry.click();
  const air = page.locator("#shipping-rate-air");
  await expect(air).toHaveValue("0");
  await air.fill("-3");
  await save.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("non-negative");
  expect(writes).toHaveLength(0);
  await air.fill("3.75");
  await save.click();
  await expect(page.getByText("Shipping methods saved")).toBeVisible();
  expect(JSON.parse(writes[0])[0].baseRate).toBe(3.75);
});
