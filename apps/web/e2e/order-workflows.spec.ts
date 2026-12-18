import { test, expect } from "./export-fixture";

test.beforeEach(async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "Only runs against the isolated export");
  const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
    role: "authenticated", user_metadata: { full_name: "Example staff" } };
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  await page.route("https://*.supabase.co/**", route => {
    const path = new URL(route.request().url()).pathname;
    const role = "super_admin";
    const json = path.endsWith("/auth_context") ? { role, is_staff: true, is_super_admin: true, active: true, authenticated: true }
      : path.includes("/auth/v1/user") ? user : path.endsWith("/profiles") ? { role } : [];
    return route.fulfill({ json, headers: { "content-range": "*/0", "access-control-expose-headers": "content-range" } });
  });
});

test("older orders keep their server filters, clear selections and reset to the newest batch on changes", async ({ page }) => {
  const queries: URLSearchParams[] = [];
  await page.route("**/rest/v1/admin_orders_view**", route => {
    if (route.request().method() !== "GET") return route.fallback();
    const qs = new URL(route.request().url()).searchParams;
    queries.push(qs);
    const offset = Number(qs.get("offset"));
    const rows = Array.from({ length: offset ? 1 : 250 }, (_, i) => ({
      id: String(i + offset), reference: "CS-" + (i + offset), status: "pending",
      payment_status: qs.get("payment_status")?.slice(3) || "failed",
      created_at: "2026-12-12T11:00:00Z", total: 10,
    }));
    return route.fulfill({ json: rows, headers: {
      "content-range": offset ? "250-250/251" : "0-249/251", "access-control-expose-headers": "content-range",
    } });
  });
  await page.goto("/admin/orders/?payment=failed&from=2026-12-12");
  await page.getByRole("button", { name: "Select CS-0", exact: true }).click();
  await page.getByRole("button", { name: "Older orders" }).click();
  await expect(page.getByRole("button", { name: "Select CS-250" })).toBeVisible();
  await expect(page).toHaveURL(/batch=2/);
  expect(queries.at(-1)?.get("offset")).toBe("250");
  expect(queries.at(-1)?.get("payment_status")).toBe("eq.failed");
  expect(queries.at(-1)?.get("created_at")).toBe("gte.2026-12-12T00:00:00.000Z");
  await page.getByLabel("Order payment status").selectOption("pending");
  await expect(page.getByRole("button", { name: "Select CS-0", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(queries.at(-1)?.get("payment_status")).toBe("eq.pending");
  await expect(page).not.toHaveURL(/batch=/);
  await expect(page.getByRole("button", { name: "Bulk Status Update" })).toHaveCount(0);
});

test("staff can combine a quick view with UTC calendar dates and reset at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 810 });
  await page.goto("/admin/orders/");
  await page.getByRole("button", { name: "Failed payments", exact: true }).click();
  await expect(page.getByLabel("Order payment status")).toHaveValue("failed");
  await page.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(page).toHaveURL(/from=/);
  const query = new URL(page.url()).searchParams;
  expect(Date.parse(query.get("to")!) - Date.parse(query.get("from")!)).toBe(6 * 86_400_000);
  expect(query.get("payment")).toBe("failed");
  await page.reload();
  await expect(page.getByRole("button", { name: "Failed payments", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.locator(".admin-main").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page).toHaveURL(/\/admin\/orders\/?$/);
  await expect(page.getByLabel("Created from")).toHaveValue("");
  await expect(page.getByLabel("Order payment status")).toHaveValue("");
});

test("a deep link opens an older order outside the active filters without replacing the list", async ({ page }) => {
  const id = "00000000-0000-0000-0000-000000000002";
  let writes = 0;
  await page.route("**/rest/v1/rpc/admin_mutate", route => {
    writes++;
    return route.fulfill({ status: 403, json: { message: "Drafts must not be saved" } });
  });
  await page.route("**/rest/v1/admin_orders_view**", route => {
    const qs = new URL(route.request().url()).searchParams;
    if (qs.get("id") !== "eq." + id) return route.fulfill({ json: [] });
    expect(qs.has("payment_status")).toBe(false);
    expect(qs.has("status")).toBe(false);
    expect(qs.get("limit")).toBe("1");
    return route.fulfill({ json: [{ id, reference: "CS-OLD", status: "delivered",
      payment_status: "confirmed", created_at: "2025-01-01T09:00:00Z", total: 30 }] });
  });
  await page.goto("/admin/orders/?payment=failed&status=pending&open=" + id);
  const order = page.getByRole("dialog", { name: "Order CS-OLD" });
  await expect(order).toBeVisible();
  await expect(page).not.toHaveURL(/open=/);
  const preview = order.getByRole("region", { name: "Customer tracking preview" });
  await expect(preview).toContainText("La gaarsiiyay");
  await order.getByLabel("Change stage").selectOption("inspection");
  await expect(preview).toContainText("Baaritaanka");
  await expect(order.getByRole("button", { name: "Save stage" })).toBeVisible();
  await order.getByRole("button", { name: "Discard" }).click();
  await expect(preview).toContainText("La gaarsiiyay");
  expect(writes).toBe(0);
  await order.getByRole("button", { name: "Close order" }).click();
  await expect(order).toBeHidden();
  await expect(page.getByLabel("Order payment status")).toHaveValue("failed");
  await expect(page.getByLabel("Order status", { exact: true })).toHaveValue("pending");
  await expect(page.getByText("No results match your filters")).toBeVisible();
});
