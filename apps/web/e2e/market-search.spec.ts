import type { Page } from "@playwright/test";
import { test, expect } from "./export-fixture";

type Role = "super_admin" | "manager" | "staff" | "failed";
type Action = { action: "read" } | { action: "stop"; provider: "apify" };

async function setup(page: Page, role: Role, reply: (action: Action) => { status?: number; json: unknown }) {
  const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid", role: "authenticated" };
  const coarse = role === "super_admin" ? "super_admin" : "staff";
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  await page.route("https://*.supabase.co/**", async route => {
    const req = route.request();
    const endpoint = new URL(req.url()).pathname.split("/").at(-1);
    let json: unknown = [];
    if (endpoint === "auth_context") json = {
      role: coarse, is_staff: true, is_super_admin: coarse === "super_admin", active: true, authenticated: true,
    };
    if (endpoint === "user") json = user;
    if (endpoint === "profiles") json = { role: coarse };
    if (endpoint === "staff_profiles") json = [{ role: "operations_director", is_super_admin: false }];
    if (endpoint === "permissions" && role === "failed") return route.fulfill({ status: 403, json: {} });
    if (endpoint === "permissions" && role === "manager") json = [{ permission: "manage_roles" }];
    return route.fulfill({ json, headers: { "content-range": "*/1", "access-control-expose-headers": "content-range" } });
  });
  const actions: Action[] = [];
  await page.route("https://*.supabase.co/functions/v1/marketplace-pilot", route => {
    const req = route.request();
    expect(req.headers().authorization).toBe("Bearer offline");
    expect(req.method()).toBe("POST");
    const body: Action = req.postDataJSON();
    expect(["read", "stop"]).toContain(body.action);
    actions.push(body);
    return route.fulfill(reply(body));
  });
  return actions;
}

function usage(stopped = false) {
  // The current staff pilot meters Apify only. API.SH is a read-only standby.
  const state = stopped ? "allowance-stop" : "configured";
  return {
    ok: true,
    accounts: {
      apish: { free: 70 },
      apify: { allowed: true, used: 0.1, max: 5 },
    },
    availability: [
      { market: "1688", text: state, photo: state, link: state },
      { market: "alibaba", text: state, photo: state, link: state },
      { market: "chinagoods", text: state, photo: state, link: "source-off" },
      { market: "yiwugo", text: "source-off", photo: "source-off", link: "source-off" },
    ],
    budgets: [
      { provider: "apify", granted: stopped ? 50 : 5000000, reserved: 50, remaining: stopped ? 0 : 4999950, expiresAt: 1924934400000 },
    ],
  };
}

test.beforeEach(() => test.skip(process.env.E2E_OFFLINE !== "1", "Uses a synthetic staff session and static export only"));

test("missing configuration keeps the setup guide, all methods and both accounts visible on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const actions = await setup(page, "super_admin", () => ({ status: 503, json: { error: "setup_required" } }));
  await page.goto("/admin/market-search/");
  await expect(page.getByRole("heading", { name: "Unified search" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t load marketplace settings" })).toBeVisible();
  await expect(page.getByText(/YiwuGo awaits written permission/)).toBeVisible();
  await expect(page.getByRole("cell")).toHaveCount(12);
  await expect(page.getByText("Unverified", { exact: true })).toHaveCount(12);
  await expect(page.getByRole("article", { name: "API.SH" })).toContainText("Standby");
  await expect(page.getByRole("article", { name: "Apify" })).toContainText("Account usage unavailable");
  await expect(page.getByText("Balance unavailable")).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Stop / })).toHaveCount(0);
  await page.getByText("Confirm marketplace rights").click();
  await expect(page.getByText(/written authorization from YiwuGo/)).toBeVisible();
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(page.getByRole("row", { name: /ChinaGoods/ })).toContainText("$0.022");
  await page.getByRole("slider").press("End");
  await expect(page.getByRole("row", { name: /ChinaGoods/ })).toContainText("$22.00");
  expect(await page.locator(".admin-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(actions).toEqual([{ action: "read" }]);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(() => actions.length).toBe(2);
  expect(actions[1]).toEqual({ action: "read" });
  await expect(page.getByRole("link", { name: "Seller accounts", exact: true })).toHaveCount(0);
});

test("authorized managers can review balances and confirm a stop for exactly one provider", async ({ page }) => {
  const actions = await setup(page, "manager", body => ({ json: usage(body.action === "stop") }));
  await page.goto("/admin/market-search/");
  const table = page.getByRole("table", { name: "Marketplace availability" });
  await expect(table.getByText("Staff pilot", { exact: true })).toHaveCount(8);
  await expect(table.getByText("Not connected")).toHaveCount(4);
  await expect(table.getByRole("row", { name: /YiwuGo/ }).getByText("Not connected")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Live search · Staff only" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Apify" })).toContainText("$4.99995");
  await expect(page.getByRole("article", { name: "API.SH" })).toContainText("70 credits");
  const stop = page.getByRole("button", { name: "Stop Apify" });
  await stop.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(actions).toEqual([{ action: "read" }]);
  await stop.click();
  await page.getByRole("button", { name: "Confirm stop" }).click();
  await expect(page.getByText("Apify searches stopped.")).toBeVisible();
  await expect(page.getByRole("button", { name: "No remaining allowance" })).toBeDisabled();
  await expect(table.getByText("Paused")).toHaveCount(8);
  await expect(page.getByRole("button", { name: "Stop API.SH" })).toHaveCount(0);
  expect(actions).toEqual([{ action: "read" }, { action: "stop", provider: "apify" }]);
});

test("a partial stop response never confirms success or retains stale balances", async ({ page }) => {
  await setup(page, "super_admin", body => ({ json: body.action === "read" ? usage() : { ...usage(), budgets: [] } }));
  await page.goto("/admin/settings/?tab=marketplaces");
  await expect(page).toHaveURL(/\/admin\/market-search\/$/);
  await page.getByRole("button", { name: "Stop Apify" }).click();
  await page.getByRole("button", { name: "Confirm stop" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t confirm the stop" })).toBeVisible();
  await expect(page.getByText(/70 credits|\$4\.99995/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Live search · Staff only" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Stop / })).toHaveCount(0);
});

for (const role of ["staff", "failed"] as const) {
  test(role + " permission checks do not request balances or reveal stops", async ({ page }) => {
    const actions = await setup(page, role, () => ({ json: usage() }));
    await page.goto("/admin/market-search/");
    await expect(page.getByText(role === "failed" ? /Couldn’t verify your permissions/ : /Your role can review setup/)).toBeVisible();
    await expect(page.getByText("Balance restricted")).toHaveCount(2);
    await expect(page.getByRole("button", { name: /^Stop |^Refresh$/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Estimate", exact: true }).click();
    await expect(page.getByRole("table", { name: "Estimated reservations" })).toBeVisible();
    expect(actions).toEqual([]);
  });
}

test("old staff bookmarks open Staff & Roles and settings no longer duplicates the editors", async ({page}) => {
  await setup(page, "super_admin", () => ({ json: usage() }));
  await page.goto("/admin/settings/");
  const tabs = page.getByRole("group", { name: "Settings sections" });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("button", {name: /Staff|Marketplaces/})).toHaveCount(0);
  await page.goto("/admin/settings/?tab=staff");
  await expect(page).toHaveURL(/\/admin\/staff\/$/);
  await expect(page.getByRole("heading", {name: "Staff & Roles", exact: true})).toBeVisible();
});

test("retired seller accounts cannot be pinned, searched or opened, and old bookmarks land in unified search", async ({ page }) => {
  await setup(page, "super_admin", () => ({ json: usage() }));
  await page.setViewportSize({ width: 1280, height: 900 });
  const accountRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith("/marketplace_accounts")) accountRequests.push(request.url());
  });
  await page.addInitScript(() => localStorage.setItem("chinasuuq.admin.pins.00000000-0000-0000-0000-000000000001",
    JSON.stringify(["/admin/marketplaces", "/admin/rates"])));
  await page.goto("/admin/marketplaces/");
  await expect(page).toHaveURL(/\/admin\/market-search\/$/);
  await expect(page.getByRole("heading", { name: "Unified search" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Administration" });
  await expect(nav.getByRole("link", { name: "Seller accounts", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Exchange Rates", exact: true })).toHaveCount(1);
  await nav.getByRole("button", { name: "Edit quick access" }).click();
  await expect(nav.getByRole("button", { name: "Pin Seller accounts" })).toHaveCount(0);
  await nav.getByRole("button", { name: "Done editing quick access" }).click();
  await page.getByRole("button", { name: "Open command palette" }).click();
  await page.getByRole("combobox", { name: "Search pages and actions" }).fill("Seller accounts");
  await expect(page.getByRole("option", { name: "Seller accounts", exact: true })).toHaveCount(0);
  expect(accountRequests).toEqual([]);
});

test("exchange-rate history is reachable under Currency and stays pinnable", async ({ page }) => {
  await setup(page, "super_admin", () => ({ json: usage() }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/admin/settings/?tab=currency");
  const nav = page.getByRole("navigation", { name: "Administration" });
  const rates = { name: "Exchange Rates", exact: true };
  await expect(nav.getByRole("link", rates)).toHaveCount(0);
  await page.getByRole("link", { name: "Rate history", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/rates\/$/);
  await expect(nav.getByRole("link", { name: "Settings", exact: true })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Edit quick access" }).click();
  await nav.getByRole("group", { name: "Additional tools" }).getByRole("button", { name: "Pin Exchange Rates" }).click();
  await nav.getByRole("button", { name: "Done editing quick access" }).click();
  await page.reload();
  await expect(nav.getByRole("group", { name: "Quick access" }).getByRole("link", rates)).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", rates)).toHaveCount(1);
});
