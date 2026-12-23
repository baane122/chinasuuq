import { test, expect } from "./export-fixture";
import { defaultLanding, LANDING_KEY, type LandingContent } from "../src/lib/landingContent";
import type { Page } from "@playwright/test";

type Published = { key: string; updated_at: string; value: LandingContent };

async function staffFixture(page: Page, role: "super_admin" | "staff" = "super_admin") {
  const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid", role: "authenticated" };
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  const writes: Published[] = [];
  let row: Published | null = null;
  await page.route("https://*.supabase.co/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const endpoint = url.pathname.split("/").at(-1);
    let json: unknown = [];
    if (endpoint === "auth_context") json = {role, is_staff: true, is_super_admin: role === "super_admin", active: true, authenticated: true};
    if (endpoint === "user") json = user;
    if (endpoint === "profiles") json = { role };
    if (endpoint === "staff_profiles") json = [{ role: "warehouse_staff", is_super_admin: false }];
    if (endpoint === "landing_page") {
      if (req.method() === "GET") json = row ? [row] : [];
      else {
        expect(role).toBe("super_admin");
        if (req.method() === "PATCH") {
          expect(url.searchParams.get("key")).toBe("eq." + LANDING_KEY);
          if (url.searchParams.get("updated_at") !== "eq." + row?.updated_at) return route.fulfill({ json: [] });
        } else {
          expect(req.method()).toBe("POST");
          expect(row).toBeNull();
        }
        row = { key: LANDING_KEY, ...req.postDataJSON() };
        writes.push({ ...row! });
        json = row;
      }
    }
    return route.fulfill({ json, headers: { "content-range": "*/1", "access-control-expose-headers": "content-range" } });
  });
  return { writes, change: () => { row = { key: LANDING_KEY, value: defaultLanding, updated_at: "2026-12-22T01:00:00Z" }; } };
}

test.beforeEach(() => test.skip(process.env.E2E_OFFLINE !== "1", "Synthetic staff session and isolated export only"));

test("landing studio validates and publishes both languages, restores locally, and rejects stale edits", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const fixture = await staffFixture(page);
  await page.goto("/admin/landing/");
  const field = page.getByRole("textbox", { name: "Headline", exact: true });
  const publish = page.getByRole("button", { name: "Publish changes" });
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Publish website" });
  await expect(field).toBeEnabled();
  await field.fill("  ");
  await expect(publish).toBeDisabled();
  await field.fill("Find your supplier");
  await page.getByRole("button", { name: "Soomaali" }).click();
  await field.fill("Hel alaabtaada");
  await page.getByRole("switch", { name: "Motion graphics" }).click();
  await page.getByRole("button", { name: "Alibaba.com" }).click();
  await page.getByRole("combobox", { name: "Button destination" }).selectOption("whatsapp");
  await page.getByRole("button", { name: "Phone preview" }).click();
  await expect(page.getByRole("region", { name: "Layout preview" })).toContainText("Hel alaabtaada");
  expect(await page.locator(".admin-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await page.getByRole("button", {name: "Resume draft"}).click();
  await expect(field).toHaveValue("Find your supplier");
  await publish.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(fixture.writes).toHaveLength(0);
  await publish.click();
  await confirm.click();
  await expect(page.getByText("Both languages published.")).toBeVisible();
  expect(fixture.writes[0]).toMatchObject({ key: LANDING_KEY, value: {
    en: { headline: "Find your supplier" }, so: { headline: "Hel alaabtaada" },
    motion: false, featuredMarket: "alibaba", action: "whatsapp",
  }});
  await page.getByRole("button", {name: "Restore to draft"}).click();
  await expect(field).toHaveValue(defaultLanding.en.headline);
  expect(fixture.writes).toHaveLength(1);
  await publish.click();
  await confirm.click();
  await expect(page.getByText("Both languages published.")).toBeVisible();
  await expect(publish).toBeDisabled();
  expect(fixture.writes[1]?.value).toEqual(defaultLanding);
  await field.fill("An edit");
  fixture.change();
  await publish.click();
  await confirm.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/changed|confirmed/);
  await expect(field).toHaveValue("An edit");
  expect(fixture.writes).toHaveLength(2);
});

test("staff without publishing access can only preview", async ({page}) => {
  const fixture = await staffFixture(page, "staff");
  await page.goto("/admin/landing/");
  await expect(page.getByRole("button", { name: "Full preview" })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Headline", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Publish changes" })).toHaveCount(0);
  expect(fixture.writes).toHaveLength(0);
});

test("studio opens the complete Somali draft in a separate tab without publishing", async ({ page, context }) => {
  const fixture = await staffFixture(page);
  // Popup navigations use the browser context route, not the originating page's routes.
  const { default: path } = await import("node:path");
  const { stat } = await import("node:fs/promises");
  const root = path.resolve("out");
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://export.invalid") return route.abort();
    let file = path.resolve(root, "." + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return route.abort();
    const info = await stat(file).catch(() => null);
    if (!info) return route.abort();
    if (info.isDirectory()) file = path.join(file, "index.html");
    return route.fulfill({ path: file });
  });
  await page.goto("/admin/landing/");
  await page.getByRole("button", { name: "Soomaali" }).click();
  await page.getByRole("textbox", { name: "Headline", exact: true }).fill("Dukaankaaga");
  const [preview] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "Full preview" }).click(),
  ]);
  await expect(preview.locator("html")).toHaveAttribute("lang", "so");
  await expect(preview.getByRole("heading", {level: 1})).toContainText("Dukaankaaga");
  expect(await preview.evaluate(() => window.opener === null)).toBe(true);
  expect(await page.evaluate(() => sessionStorage.getItem("cs-landing-preview"))).toBeNull();
  expect(fixture.writes).toHaveLength(0);
  await preview.close();
});

test("dashboard attributes activity to unified markets and links to the matching date window", async ({ page }) => {
  await staffFixture(page);
  await page.route("**/rest/v1/rpc/admin_revenue_by_marketplace", route => route.fulfill({
    json: [{ marketplace: "Alibaba.com", revenue: 892, orders: 4 }, { marketplace: "1688", revenue: 413, orders: 3 }],
  }));
  await page.goto("/admin/");
  const panel = page.getByRole("region", {name: "Unified market"});
  await expect(panel.getByRole("link", { name: /Alibaba.com orders · 4 orders/ })).toBeVisible();
  await expect(panel.getByRole("link", { name: /YiwuGo orders · No orders attributed/ })).toBeVisible();
  const url = new URL((await panel.getByRole("link", { name: /Alibaba.com orders/ }).getAttribute("href"))!, page.url());
  expect(url.searchParams.get("from")).toBeTruthy();
  expect(url.searchParams.get("app")).toBe("alibaba");
  await expect(panel.getByRole("link", { name: /Alibaba.com orders/ })).toContainText("68%");
  await expect(panel.getByRole("link", { name: /1688 orders/ })).toContainText("32%");
  await expect(page.getByRole("navigation", {name: "Operations"}).getByRole("link", {name: /Failed payments/}))
    .toHaveAttribute("href", "/admin/orders/?payment=failed");
});

test("staff can find mobile banners, unified search and product pins from Mission Control", async ({page}) => {
  await staffFixture(page, "staff");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/admin/");
  const quick = page.getByRole("group", { name: "Quick access" });
  const mobile = page.getByRole("navigation", { name: "Storefront tools" });
  await expect(quick.getByRole("link", { name: "Mobile home" })).toHaveAttribute("href", "/admin/mobile/");
  await expect(quick.getByRole("link", { name: "Unified search" })).toHaveAttribute("href", "/admin/market-search/");
  await expect(quick.getByRole("link", { name: "WhatsApp templates" })).toHaveAttribute("href", "/admin/whatsapp/");
  await expect(mobile.getByRole("link", { name: /Mobile home banners/ })).toHaveAttribute("href", "/admin/mobile/");
  await expect(mobile.getByRole("link", { name: /Unified search/ })).toHaveAttribute("href", "/admin/market-search/");
  await expect(mobile.getByRole("link", { name: /Pinned products/ })).toHaveAttribute("href", "/admin/trending/?tab=mobile");
  await expect(mobile.getByRole("link", { name: /Website studio/ })).toHaveAttribute("href", "/admin/landing/");
  await expect(mobile.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", "/admin/whatsapp/");
  await expect(mobile).toContainText("Build 7+");
  await expect(page.getByRole("link", { name: "Search controls" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open command palette" }).click();
  const command = page.getByRole("combobox", { name: "Search pages and actions" });
  await command.fill("banners");
  await expect(page.getByRole("option", { name: "Mobile home" })).toHaveAttribute("aria-selected", "true");
  await command.fill("Apify");
  await expect(page.getByRole("option", { name: "Unified search" })).toHaveAttribute("aria-selected", "true");
  await command.fill("WhatsApp");
  await expect(page.getByRole("option", { name: "WhatsApp templates" })).toHaveAttribute("aria-selected", "true");
  await command.press("Escape");
  await page.setViewportSize({ width: 320, height: 700 });
  const dock = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(dock.getByRole("link", { name: "Banners" })).toHaveAttribute("href", "/admin/mobile/");
  await expect(dock.getByRole("link", { name: "Search setup" })).toHaveAttribute("href", "/admin/market-search/");
  await expect(dock.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "/admin/whatsapp/");
  await expect(mobile.getByRole("link", { name: /Mobile home banners/ })).toBeVisible();
  expect(await mobile.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test("market controls show configured methods, leave missing markets unverified and confirm a stop", async ({page}) => {
  await staffFixture(page);
  const actions: unknown[] = [];
  await page.route("**/api/admin/marketplace-usage", route => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer offline");
    const body = request.postDataJSON();
    actions.push(body);
    return route.fulfill({ json: {
      availability: [{market: "1688", text: "configured", photo: "photo-off", link: "source-off"}],
      budgets: [{provider: "apish", granted: 8, reserved: 0, remaining: body.action === "stop" ? 0 : 8, expiresAt: 1924934400000}],
      sifalo: {sandbox: false, walletSandbox: false},
    }});
  });
  await page.goto("/admin/settings/?tab=marketplaces");
  await expect(page.getByText("Configured", {exact: true})).toHaveCount(1);
  await expect(page.getByText("Photos off", {exact: true})).toHaveCount(1);
  await expect(page.getByText("Unverified", {exact: true})).toHaveCount(9);
  const stop = page.getByRole("button", { name: "Stop API.SH" });
  await stop.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(actions).toEqual([{action: "read"}]);
  await stop.click();
  await page.getByRole("button", {name: "Confirm stop"}).click();
  await expect(page.getByText("API.SH searches stopped.")).toBeVisible();
  expect(actions).toEqual([{action: "read"}, {action: "stop", provider: "apish"}]);
});
