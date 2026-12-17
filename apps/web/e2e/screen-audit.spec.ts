/** E2E_OFFLINE=1 npx playwright test screen-audit.spec.ts
 * Serve the static export, never a live customer session. Discover pages from
 * the App Router source so a page missing from the export fails the audit.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "./export-fixture";
import { SOMALIA_PICKS } from "../src/lib/somaliaPicks";

const routes = readdirSync("src/app", { recursive: true, encoding: "utf8" })
  .filter(file => path.basename(file) === "page.tsx")
  .map(file => ({
    protected: file.includes("(protected)"),
    pathname: "/" + file.split(path.sep).filter(part => !part.startsWith("(") && part !== "page.tsx")
      .map(part => part + "/").join(""),
  }))
  .sort((a, b) => Number(a.protected) - Number(b.protected) || a.pathname.localeCompare(b.pathname));

async function auditCatalog(page: Page) {
  const categories = new Set(SOMALIA_PICKS.map(pick => pick.slug));
  expect(categories.size).toBeGreaterThan(0);
  const filter = page.locator("#product-category");
  const cards = page.locator("#product-grid [data-product-id]");
  const more = page.locator('button[aria-controls="product-grid"]');
  await expect(filter.locator("option")).toHaveCount(categories.size + 1);
  for (const slug of categories) {
    await filter.selectOption(slug);
    const expected = SOMALIA_PICKS.filter(pick => pick.slug === slug).map(pick => pick.id).sort();
    let count = await cards.count();
    while (count < expected.length && await more.isVisible()) {
      await more.click();
      await expect.poll(() => cards.count()).toBeGreaterThan(count);
      count = await cards.count();
    }
    const ids = await cards.evaluateAll(els => els.map(el => el.getAttribute("data-product-id")));
    expect(ids.sort(), slug).toEqual(expected);
  }
  await filter.selectOption("");
  while (await more.isVisible()) {
    const before = await cards.count();
    await more.click();
    await expect.poll(() => cards.count()).toBeGreaterThan(before);
  }
  const actual = await cards.evaluateAll(els => els.map(el => ({
    id: el.getAttribute("data-product-id"),
    name: el.querySelector("strong")?.textContent,
    image: el.querySelector("img")?.getAttribute("src"),
  })));
  expect(actual).toEqual(SOMALIA_PICKS.map(p => ({ id: p.id, name: p.titleSo, image: p.image })));
  console.log("Verified", actual.length, "product cards across", categories.size, "categories in Somali.");
}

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
      : pathname.includes("/auth/v1/user") ? staff : pathname.endsWith("/profiles") ? { role } : [];
    return route.fulfill({ json, headers: { "content-range": "*/0", "access-control-expose-headers": "content-range" } });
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
      const response = await page.goto(route.pathname);
      expect(response?.status()).toBe(200);
      const title = route.protected ? ".admin-body h1" : route.pathname === "/admin/login/" ? "h1" : "main h1";
      await expect(page.locator(title).first()).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/Something went wrong|Minified React error|Application error/);
      expect(new URL(page.url()).pathname).toBe(route.pathname);
      if (route.protected) {
        const open = page.getByRole("button", { name: "Open menu", exact: true });
        await open.click();
        const nav = page.getByRole("navigation", { name: "Administration" });
        await expect(nav).toBeVisible();
        const active = nav.locator('a[aria-current="page"]');
        await expect(active).toHaveCount(1);
        const current = new URL((await active.getAttribute("href"))!, page.url());
        expect(current.pathname.replace(/\/?$/, "/")).toBe(route.pathname);
        if (route.pathname === "/admin/") {
          const items = await nav.getByRole("link").evaluateAll(links =>
            links.map(link => (link as HTMLAnchorElement).pathname.replace(/\/?$/, "/")));
          expect(items.sort()).toEqual(routes.filter(r => r.protected).map(r => r.pathname).sort());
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
      // Expand every product before validating the export's image bytes.
      if (route.pathname === "/") await test.step("Somali catalog", () => auditCatalog(page));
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
  expect([...failures]).toEqual([]);
});
