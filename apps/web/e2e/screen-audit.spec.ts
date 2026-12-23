/** E2E_OFFLINE=1 npx playwright test screen-audit.spec.ts
 * Serve the static export, never a live customer session. Discover pages from
 * the App Router source so a page missing from the export fails the audit.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test, expect } from "./export-fixture";

const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .filter(file => path.basename(file) === "page.tsx")
  .map(file => ({
    protected: file.includes("(protected)"),
    pathname: "/" + file.split(path.sep).filter(part => !part.startsWith("(") && part !== "page.tsx")
      .map(part => part + "/").join(""),
  }))
  .sort((a, b) => Number(a.protected) - Number(b.protected) || a.pathname.localeCompare(b.pathname));

test("each web screen renders and links to exported pages and assets on a phone", async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "Local export only");
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const staff = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
    role: "authenticated", user_metadata: { full_name: "Example staff" } };
  await page.addInitScript(user => {
    localStorage.setItem("chinasuuq-locale", "so");
    if (location.pathname.startsWith("/admin/") && location.pathname !== "/admin/login/") {
      localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
        access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
        user, token_type: "bearer",
      }));
    }
  }, staff);
  await page.route("https://*.supabase.co/**", route => {
    const { pathname } = new URL(route.request().url());
    const role = "super_admin";
    const json = pathname.endsWith("/auth_context")
      ? { role, is_staff: true, is_super_admin: true, active: true, authenticated: true }
      : pathname.includes("/auth/v1/user") ? staff : pathname.endsWith("/profiles") ? { role }
      : pathname.endsWith("/can_manage_order_profit") ? true : [];
    return route.fulfill({ json, headers: { "content-range": "*/0", "access-control-expose-headers": "content-range" } });
  });

  // The authenticated Vercel function is outside the Next static export.
  // Verify the real request shape and let the dashboard render a zero-provider state.
  expect(statSync("../../api/admin/marketplace-usage.ts").isFile()).toBe(true);
  let usageReads = 0;
  await page.route("https://export.invalid/api/admin/marketplace-usage", route => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    expect(request.postDataJSON()).toEqual({action: "read"});
    expect(request.headers().authorization).toBe("Bearer offline");
    usageReads++;
    return route.fulfill({json: {
      budgets: [], availability: [], sifalo: {sandbox: false, walletSandbox: false},
    }});
  });

  const failures = new Set<string>();
  const links = new Map<string, string>();
  const targets = new Set<string>();
  page.on("pageerror", error => failures.add(page.url() + ": " + error.message));
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === "https://export.invalid" && response.status() >= 400) {
      failures.add(page.url() + " → " + url.pathname + " HTTP " + response.status());
    }
  });

  expect(routes.some(route => route.protected)).toBe(true);
  expect(routes.some(route => route.pathname === "/")).toBe(true);
  for (const route of routes) {
    await test.step(route.pathname, async () => {
      const actualPath = route.pathname === "/admin/marketplaces/" ? "/admin/market-search/" : route.pathname;
      const response = await page.goto(route.pathname);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(actualPath + "$"));
      const title = route.protected ? ".admin-body h1" : route.pathname === "/admin/login/" ? "h1" : "main h1";
      await expect(page.locator(title).first()).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/Something went wrong|Minified React error|Application error/);
      expect(new URL(page.url()).pathname).toBe(actualPath);
      if (route.protected) {
        const open = page.getByRole("button", { name: "Open menu", exact: true });
        await open.click();
        const nav = page.getByRole("navigation", { name: "Administration" });
        await expect(nav).toBeVisible();
        const active = nav.locator('a[aria-current="page"]');
        await expect(active).toHaveCount(1);
        const current = new URL((await active.getAttribute("href"))!, page.url());
        expect(current.pathname.replace(/\/?$/, "/")).toBe(actualPath === "/admin/rates/" ? "/admin/settings/" : actualPath);
        if (route.pathname === "/admin/") {
          const items = await nav.getByRole("link").evaluateAll(links =>
            links.map(link => (link as HTMLAnchorElement).pathname.replace(/\/?$/, "/")));
          expect(items.sort()).toEqual(routes.filter(r => r.protected && !["/admin/marketplaces/", "/admin/rates/"].includes(r.pathname)).map(r => r.pathname).sort());
        }
        await page.getByRole("button", { name: "Close menu", exact: true }).click();
        await expect(open).toHaveAttribute("aria-expanded", "false");
      } else if (!route.pathname.startsWith("/admin/")) {
        await expect(page.locator("html")).toHaveAttribute("lang", "so");
        const open = page.locator('button[aria-controls="mobile-nav"]');
        await open.click();
        await expect(page.locator("#mobile-nav")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(open).toBeFocused();
      }
      if (route.pathname === "/") {
        await expect(page.locator("#markets a")).toHaveCount(4);
        await expect(page.locator("#product-grid, a[href^='/products']")).toHaveCount(0);
      }
      const screen = await page.evaluate(async () => {
        await document.fonts.ready;
        const broken: string[] = [];
        await Promise.all(Array.from(document.images, async img => {
          if (!img.src || new URL(img.src).origin !== location.origin) return;
          img.loading = "eager";
          try { await img.decode(); } catch { broken.push(img.src); }
        }));
        const boxes = [document.documentElement, ...document.querySelectorAll("main, .admin-body")];
        return {
          overflow: Math.max(...boxes.map(el => el.scrollWidth - el.clientWidth)),
          broken,
          ids: Array.from(document.querySelectorAll("[id]"), el => el.id),
          links: Array.from(document.links, link => link.href).filter(href => href.startsWith(location.origin + "/")),
        };
      });
      expect.soft(screen.overflow, route.pathname).toBeLessThanOrEqual(1);
      for (const src of screen.broken) failures.add(route.pathname + " cannot decode " + src);
      for (const id of screen.ids) targets.add(route.pathname + "#" + id);
      for (const href of screen.links) links.set(href, route.pathname);
    });
  }

  for (const [href, from] of links) {
    const url = new URL(href);
    const target = decodeURIComponent(url.pathname);
    const pagePath = target.endsWith("/") ? target : target + "/";
    if (routes.some(route => route.pathname === pagePath)) {
      if (url.hash && !targets.has(pagePath + decodeURIComponent(url.hash))) failures.add(from + " → " + href);
    } else if (!statSync(path.join("out", target), { throwIfNoEntry: false })?.isFile()) {
      failures.add(from + " → missing " + target);
    }
  }
  console.log("Checked", routes.length, "screens and", links.size, "distinct local links on the static export.");
  expect(usageReads).toBeGreaterThan(0);
  expect([...failures]).toEqual([]);
});
