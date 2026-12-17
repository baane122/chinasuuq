import { test, expect } from "./export-fixture";
import { SOMALIA_PICKS } from "../src/lib/somaliaPicks";

import type { Page } from "@playwright/test";

async function staffSession(page: Page) {
  test.skip(process.env.E2E_OFFLINE !== "1", "Only runs with the isolated export");
  const pick = SOMALIA_PICKS[0];
  const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid",
    role: "authenticated", user_metadata: { full_name: "Example staff" } };
  const role = "super_admin";
  const writes: Record<string, unknown>[] = [];
  const categoryId = "00000000-0000-0000-0000-000000000002";
  await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
    access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now()/1000) + 3600,
    user: account, token_type: "bearer",
  })), user);
  await page.route("https://*.supabase.co/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/source_products") && request.method() === "POST") {
      writes.push({ ...request.postDataJSON(), id: "00000000-0000-0000-0000-000000000003" });
      return route.fulfill({ status: 201, json: writes });
    }
    const json = path.endsWith("/auth_context") ? { role, is_staff: true, is_super_admin: true, active: true, authenticated: true }
      : path.includes("/auth/v1/user") ? user : path.endsWith("/profiles") ? { role }
      : path.endsWith("/categories") ? [{ id: categoryId, slug: pick.slug, name_en: pick.category, name_so: pick.categorySo, is_active: true }]
      : path.endsWith("/source_products") ? writes : [];
    return route.fulfill({ json, headers: { "content-range": "*/" + writes.length, "access-control-expose-headers": "content-range" } });
  });
  return { writes, categoryId, pick };
}

test("staff preview and edit a Somalia pick on mobile, then save a single private draft", async ({ page }) => {
  const { writes, categoryId, pick } = await staffSession(page);
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/admin/products/?collection=somalia");
  const ideas = page.getByRole("region", { name: "Somalia product ideas" });
  await expect(ideas.getByRole("button", { name: /^Preview / })).toHaveCount(SOMALIA_PICKS.length);
  await ideas.getByRole("button", { name: pick.category, exact: true }).click();
  await expect(ideas.getByRole("button", { name: /^Preview / })).toHaveCount(SOMALIA_PICKS.filter(p => p.slug === pick.slug).length);
  await ideas.getByLabel("Search product ideas").fill(pick.titleSo);
  await ideas.getByRole("button", { name: "Preview " + pick.title, exact: true }).click();
  const preview = page.getByRole("dialog", { name: pick.title, exact: true });
  await expect(preview).toContainText(pick.descriptionSo);
  await expect(preview.getByAltText(pick.title)).toHaveJSProperty("complete", true);
  await expect.poll(() => preview.getByAltText(pick.title).evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await preview.getByRole("button", { name: "Use as draft" }).click();
  const editor = page.getByRole("dialog", { name: "Create a draft" });
  await expect(editor.getByLabel("Title (Somali)")).toHaveValue(pick.titleSo);
  await expect(editor.getByLabel("Listing status")).toBeDisabled();
  await expect(editor.getByLabel("Listing status")).toHaveValue("draft");
  await expect(editor.getByAltText("Image 1", { exact: true })).toHaveAttribute("src", pick.image);
  await editor.getByLabel("Title (English)").fill("Sample product");
  expect(writes).toHaveLength(0);
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL(/status=draft/);
  await expect(page.getByText("Sample product", { exact: true }).first()).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ status: "draft", category_id: categoryId, category: pick.category,
    title_english: "Sample product", title_somali: pick.titleSo, stock_status: "out_of_stock", sales_count: 0,
    is_verified: false, images: ["https://chinasuuq.com" + pick.image] });
});

test("Trending opens the sourcing collection and the catalogue supports inventory drill-downs", async ({ page }) => {
  const { writes } = await staffSession(page);
  await page.goto("/admin/trending/");
  await page.getByRole("link", { name: "Explore Somalia picks" }).click();
  const ideas = page.getByRole("region", { name: "Somalia product ideas" });
  await expect(ideas).toBeVisible();
  await expect(ideas.getByRole("button", { name: /^Preview / })).toHaveCount(SOMALIA_PICKS.length);
  await page.getByRole("button", { name: "Catalogue", exact: true }).click();
  await expect(ideas).toBeHidden();
  await page.getByRole("group", { name: "Filter by inventory status" }).getByRole("button", { name: /Low stock/ }).click();
  await expect(page).toHaveURL(/stock=low_stock/);
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(page).toHaveURL(/view=grid/);
  await page.goto("/admin/products/?action=new");
  const dialog = page.getByRole("dialog", { name: "Add product" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/action=new/);
  expect(writes).toHaveLength(0);
});

test("default Products, grid, dashboard and editor display covers for legacy listings", async ({ page }) => {
  const { writes, pick } = await staffSession(page);
  const name = "Wireless Earbuds Pro";
  const listing = { id: "00000000-0000-0000-0000-000000000074", title_english: name, status: "active",
    marketplace: "1688", stock_status: "low_stock", sales_count: 5, images: [] };
  const alt = SOMALIA_PICKS.find(item => item.slug !== pick.slug)!;
  const seed = [listing, { ...listing, id: "00000000-0000-0000-0000-000000000075",
    title_english: alt.title, images: ["https://supplier.invalid/expired.jpg"] }];
  await page.route("**/rest/v1/source_products**", route => {
    const req = route.request();
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fallback();
    const url = new URL(req.url());
    const rows = url.search.includes("_curation") ? [] : seed;
    return route.fulfill({ json: rows, headers: { "content-range": "*/" + rows.length,
      "access-control-expose-headers": "content-range" } });
  });
  await page.goto("/admin/products/");
  const shelf = page.getByRole("region", { name: "Somalia picks" });
  await expect(shelf.locator("img").first()).toHaveAttribute("src", pick.image);
  const table = page.locator('table[data-mobile-rows]');
  for (const [label, expected] of [[name, pick.image], [alt.title, alt.image]]) {
    const photo = table.getByAltText(label, { exact: true });
    await photo.scrollIntoViewIfNeeded();
    await expect(photo).toHaveAttribute("src", expected);
    await expect.poll(() => photo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  const card = page.getByRole("button", { name: "Open " + name, exact: true });
  await expect(card.locator("img")).toHaveAttribute("src", pick.image);
  await expect(page.getByRole("button", { name: "Open " + alt.title, exact: true }).locator("img")).toHaveAttribute("src", alt.image);
  await card.click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByText("Reference illustration", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Use as cover" }).click();
  await expect(editor.getByAltText("Image 1", { exact: true })).toHaveAttribute("src", pick.image);
  expect(writes).toHaveLength(0);
  await page.goto("/admin/");
  const cover = page.getByAltText(name, { exact: true }).first();
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toHaveAttribute("src", pick.image);
  await expect.poll(() => cover.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});
