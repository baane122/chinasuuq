import { expect, test } from "./export-fixture";
import { SOMALIA_PICKS } from "../src/lib/somaliaPicks";

test("the public page has four quote destinations and no product gallery", async ({ page })=>{
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height:800 });
    await page.goto("/");
    await expect(page.locator("#markets a")).toHaveCount(4);
    await expect(page.locator("[href*='/products'], [href*='#products'], #products, #product-grid, .sf-front-products, [data-product-id]")).toHaveCount(0);
    await page.getByRole("button", {name: "Switch language to Somali"}).click();
    await expect(page.locator("h1")).toContainText("Afar suuq.");
    await expect(page.locator("[href*='/products'], #products")).toHaveCount(0);
    await page.locator("header .sf-lang").click();
    await expect(page.locator("html")).toHaveAttribute("lang","en");
  }
});

test("legacy product quotes still translate and keep customer edits", async ({page})=>{
  const pick = SOMALIA_PICKS.at(-1)!;
  await page.goto("/quote/?product="+pick.id+"&qty=2");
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
