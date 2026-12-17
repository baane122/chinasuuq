import { expect, test } from "./export-fixture";
import { SOMALIA_PICKS } from "../src/lib/somaliaPicks";

test("home opens pictured products without scrolling and Products shows the entire gallery", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const row = page.locator(".sf-front-products");
  const photos = row.getByRole("img");
  await expect(photos).toHaveCount(4);
  for (const img of await photos.all()) {
    await expect(img).toBeInViewport({ ratio: 1 });
    await img.evaluate(async el => (el as HTMLImageElement).decode());
  }
  const first = SOMALIA_PICKS[0];
  const opener = row.getByRole("button", { name: first.title });
  await opener.click();
  const preview = page.getByRole("dialog");
  await expect(preview).toHaveAccessibleName(first.title);
  await expect(preview.getByRole("img")).toHaveAttribute("src", first.image);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await row.getByRole("link", { name: "All products" }).click();
  await expect(page).toHaveURL(/\/products\/?$/);
  const grid = page.locator("#product-grid");
  await expect(grid.locator("img")).toHaveCount(SOMALIA_PICKS.length);
  await expect(grid.locator("img").first()).toBeInViewport();
  await expect(page.getByRole("button", { name: "Show more products" })).toHaveCount(0);
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await expect(grid.locator("strong").first()).toHaveText(first.titleSo);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole("navigation", { name: "Liiska guud" }).getByText("Hore").click();
  await expect(photos.last()).toBeInViewport({ ratio: 1 });
  await page.getByRole("navigation", { name: "Liiska guud" }).getByText("Alaabta").click();
  await expect(grid.locator("img")).toHaveCount(SOMALIA_PICKS.length);
});

test("the shop browses all categories and hands the selected item to a quote", async ({ page }) => {
  const pick = SOMALIA_PICKS.at(-1)!;
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/#products");
  const products = page.locator("#products");
  const filter = products.locator("#product-category");
  const search = products.locator("#product-search");
  const cards = products.locator("[data-product-id]");
  await expect(filter.locator("option")).toHaveCount(new Set(SOMALIA_PICKS.map(p => p.slug)).size + 1);
  await filter.selectOption(pick.slug);
  await expect(cards).toHaveCount(SOMALIA_PICKS.filter(p => p.slug === pick.slug).length);
  await search.fill("qwertyzzz");
  await expect(cards).toHaveCount(0);
  await products.getByRole("button", { name: "Clear filters" }).click();
  await expect(filter).toHaveValue("");
  await expect(search).toHaveValue("");
  await search.fill(pick.titleSo);
  const card = products.locator(`[data-product-id="${pick.id}"]`);
  await expect(card).toContainText(pick.title);
  await card.click();
  const detail = page.getByRole("dialog");
  await expect(detail).toHaveAccessibleName(pick.title);
  await expect(detail).toContainText(pick.description);
  expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
  await card.press("Enter");
  await detail.getByRole("button", { name: "Increase quantity" }).click();
  await detail.getByRole("link", { name: "Request a quote" }).click();
  await expect(page.locator("#q-qty")).toHaveValue("2");
  await expect(page.locator("#q-desc")).toHaveValue(pick.title + "\n" + pick.description);
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await expect(page.locator("#q-desc")).toHaveValue(pick.titleSo + "\n" + pick.descriptionSo);
  await page.locator("#q-desc").fill("A different design in blue");
  await page.getByRole("button", { name: "Ka saar alaabta" }).click();
  await expect(page.locator(".sf-quote-product")).toHaveCount(0);
  await expect(page.locator("#q-desc")).toHaveValue("A different design in blue");
});

test("a mobile quote link preserves intent once and allows a new request", async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "Only sends to the isolated export");
  const pick = SOMALIA_PICKS[0];
  const data: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/sourcing_requests**", async route => {
    if (route.request().method() !== "POST") return route.abort();
    data.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, body: "" });
  });
  const params = new URLSearchParams({ product: pick.id, qty: "25", url: pick.title });
  await page.goto(`/quote/?${params}`);
  await expect(page.locator("#q-desc")).toHaveValue(pick.title + "\n" + pick.description);
  await page.locator("#q-name").fill("Example customer");
  await page.locator("#q-phone").fill("+252610000000");
  await page.locator("#q-city").fill("Mogadishu");
  await page.getByRole("button", { name: "Request Quote" }).click();
  await expect(page.getByText("Request received!")).toBeVisible();
  expect(data).toHaveLength(1);
  expect(data[0]).toMatchObject({ quantity: 25, product_url: "", product_description: expect.stringContaining(pick.title) });
  await page.getByRole("button", { name: "Submit another request" }).click();
  await expect(page.locator("#q-desc")).toHaveValue("");
  await expect(page.locator("#q-qty")).toHaveValue("1");
  await expect(page.locator(".sf-quote-product")).toHaveCount(0);
});

test("invalid quantities and unknown product IDs fall back safely", async ({ page }) => {
  await page.goto("/quote/?product=not-a-product&qty=1e4&url=Travel%20bag");
  await expect(page.locator("#q-qty")).toHaveValue("1");
  await expect(page.locator("#q-desc")).toHaveValue("Travel bag");
  await expect(page.locator(".sf-quote-product")).toHaveCount(0);
});
