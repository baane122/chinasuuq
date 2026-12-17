import { expect, test } from "./export-fixture";
import { SOMALIA_PICKS } from "../src/lib/somaliaPicks";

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
