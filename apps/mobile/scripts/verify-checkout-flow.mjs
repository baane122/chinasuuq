// Run with the mobile Expo web export directory as the first argument.
// Uses the repository's Playwright install and a fully intercepted local session.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import path from "node:path";

if (!process.argv[2]) throw new Error("Expected a local Expo web export directory");
const root = path.resolve(process.argv[2]);
await stat(path.join(root, "index.html"));

const user = {
  id: "00000000-0000-4000-8000-000000000123", email: "test@example.invalid",
  role: "authenticated", aud: "authenticated", email_confirmed_at: new Date().toISOString(),
  user_metadata: { full_name: "Shopper" }, app_metadata: { provider: "email", providers: ["email"] },
};
const product = {
  id: "sample", source_product_id: "sample", source_url: "", marketplace: "1688",
  title_original: "Canvas bag", title_english: "Canvas bag", title_somali: "Boorso",
  category: "Bags", images: [], attributes: { weight: "500g" }, stock_status: "in_stock",
  price_cny_min: 350, price_cny_max: 350, price_usd_estimated: 50, domestic_shipping_cny: 0,
  sales_count: 100, supplier_rating: 4.5, moq: 3, moq_source: "manual", moq_confidence: 1,
  variants: [{ id: "color", name: "Color", stock: 10, options: [
    { label: "Sand", value: "Sand" }, { label: "Navy", value: "Navy" },
  ] }],
};

async function verify(width) {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined,
    args: (process.env.PLAYWRIGHT_EXTRA_ARGS || "").split(" ").filter(Boolean),
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height: 760 }, hasTouch: true, isMobile: true, serviceWorkers: "block",
    });
    page.setDefaultTimeout(8000);
    const errors = [], orders = [], legacy = [], feeQuotes = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.routeWebSocket("**/*", () => {});
    await page.addInitScript(item => {
      localStorage.setItem("chinasuuq-onboarding-seen", "1");
      localStorage.setItem("chinasuuq-locale", "en");
      localStorage.setItem("chinasuuq-preferred-payment", "sahal");
      localStorage.setItem("chinasuuq-local-products", JSON.stringify({
        rows: [item, { ...item, id: "coat", title_english: "Jacket", title_original: "Jacket", title_somali: "Jaakad" }],
        fetchedAt: Date.now(),
      }));
    }, product);

    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const endpoint = url.pathname;
      if (url.origin === "https://shop.invalid") {
        const file = path.resolve(root, "." + decodeURIComponent(endpoint));
        if (file !== root && !file.startsWith(root + path.sep)) return route.abort();
        const info = await stat(file).catch(() => null);
        return route.fulfill({ path: info?.isFile() ? file : path.join(root, "index.html") });
      }
      // No request may reach a real storefront, auth provider or order endpoint.
      let json = [];
      if (endpoint.endsWith("/auth/v1/token")) {
        json = { access_token: "test.token.only", refresh_token: "test", token_type: "bearer", expires_in: 3600, user };
      } else if (endpoint.endsWith("/auth/v1/user")) {
        json = user;
      } else if (endpoint.endsWith("/profiles")) {
        json = [{ id: user.id, role: "customer", language: "en", full_name: "Shopper" }];
      } else if (endpoint.endsWith("/customer_profiles")) {
        json = [{ city: "Mogadishu" }];
      } else if (endpoint.endsWith("/rpc/auth_context")) {
        json = { role: "customer", is_staff: false, is_active: true };
      } else if (endpoint.endsWith("/addresses")) {
        json = [{ id: "address", label: "Home", user_id: user.id, is_default: true, full_name: "Test Recipient",
          city: "Hargeisa", address_line1: "12 Sample Road", phone: "+252612222222" }];
      } else if (endpoint.endsWith("/customer_payment_methods")) {
        json = [{ id: "wallet", method: "sahal", identifier: "+252613333333", is_default: true }];
      } else if (endpoint.endsWith("/rpc/fx_rates")) {
        // The stale scalar must never override this merchandise tier.
        json = { cny_per_usd: 6.66, sos_per_usd: 530, service_fee_pct: 0.05 };
      } else if (endpoint.endsWith("/rpc/quote_mobile_service_fee") && request.method() === "POST") {
        const input = request.postDataJSON();
        feeQuotes.push(input);
        // The quote endpoint returns the fee amount only, in cents.
        json = input.p_goods_cents === 15766 ? 1261 : null;
      } else if (endpoint.endsWith("/rpc/submit_mobile_order") && request.method() === "POST") {
        legacy.push(request.postDataJSON());
        return route.fulfill({ status: 400, json: { message: "Unexpected legacy checkout" } });
      } else if (endpoint.endsWith("/rpc/submit_mobile_order_v2") && request.method() === "POST") {
        orders.push(request.postDataJSON());
        // 3 × ¥350 ÷ 6.66 rounds once to $157.66. Freight is separate.
        json = { id: "00000000-0000-4000-8000-000000000888", total_usd: 170.27, subtotal_usd: 157.66, service_fee_usd: 12.61 };
      }
      return route.fulfill({ json });
    });

    const text = value => page.getByText(value, { exact: true }).last();
    const tap = value => text(value).click();
    await page.goto("https://shop.invalid/home");
    await text("Shop by category").waitFor();
    const categoryTab = width === 320 ? "Browse" : "Categories";
    assert.deepEqual(await page.locator("[role=tab]").allInnerTexts(), ["Home", categoryTab, "Basket", "Orders", "Account"]);
    for (const market of ["1688", "Alibaba.com", "YiwuGo", "ChinaGoods"]) await text(market).waitFor();
    await page.getByRole("button", { name: "Soomaali" }).click();
    await text("Qaybaha alaabta").waitFor();
    await page.getByRole("button", { name: "English" }).click();
    await page.locator('[aria-label="Find by photo"]').last().click();
    await tap("Try this photo");
    await text("Example · Handbag").waitFor();
    await tap("Draft a request");
    await tap("Save draft");
    await text("Saved on this device. Nothing was sent.").waitFor();
    await tap("Remove saved draft");
    await page.getByRole("button", { name: "Back", exact: true }).last().click();
    await tap(categoryTab);
    await text("Shop a market").waitFor();
    await tap("Alibaba.com");
    await page.getByLabel("Search or paste a link", { exact: true }).last().fill("https://www.alibaba.com/product-detail/test_123456789.html");
    await tap("Draft a request");
    await text("Quote draft").waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).last().click();
    await page.getByRole("button", { name: "Back", exact: true }).last().click();
    await tap("Basket");
    await text("Your cart is empty").waitFor();
    await tap("Orders");
    await text("My Orders").waitFor();
    await tap("Account");
    await text(/^Sign in$/i).waitFor();
    assert.equal(orders.length, 0);
    assert.deepEqual(errors, []);
    console.log("Unified app navigation passed at " + width + "px");

    await page.goto("https://shop.invalid/search");
    await text("Jacket").waitFor();
    await page.locator("input:visible").first().fill("canvas");
    await text("Jacket").waitFor({ state: "hidden" });
    await tap("Canvas bag");
    await tap("Navy");
    await tap("Sign in to buy");
    await page.locator("input[type=email]:visible").last().fill(user.email);
    await page.locator("input[type=password]:visible").last().fill("only-a-test");
    await tap(/^Sign in$/i);
    await tap("Buy Now");
    const assertNoFeeRates = async () => {
      assert.doesNotMatch(await page.locator("body").innerText(), /\d\s*%|\$500\.01|\$2,000\.01/);
    };
    await text("$12.61").waitFor();
    await assertNoFeeRates();
    await tap("Review WhatsApp & PDF");
    await text("Print or save PDF").waitFor();
    await text("WhatsApp text").waitFor();
    await text("Share your basket").waitFor();
    const artwork = page.getByTestId("quote-artwork");
    await artwork.getByText("Service fee", { exact: true }).waitFor();
    await artwork.getByText("$12.61", { exact: true }).waitFor();
    await artwork.getByText("$157.66", { exact: true }).first().waitFor();
    await text("Basket estimate").waitFor();
    await assertNoFeeRates();
    await page.getByRole("button", { name: "Close", exact: true }).last().click();
    assert.equal(orders.length, 0);
    await tap(/^(Proceed to )?Checkout/i);
    await text(/Home · Hargeisa/).waitFor();
    await tap("Continue");
    await text(/Est. \$15.00/).waitFor();
    await tap("Continue");
    await tap(/Use saved/);
    await tap("Continue");
    await text("Color: Navy").waitFor();
    await text(/Payment · SAHAL/).waitFor();
    await text(/^service fee$/i).waitFor();
    await assertNoFeeRates();
    await text("$12.61").waitFor();
    await text("$170.27").waitFor();
    await page.getByRole("checkbox").last().click();
    await tap("Place Order");
    await text("Order placed!").waitFor();
    await assertNoFeeRates();
    assert.ok(feeQuotes.some(q => q.p_goods_cents === 15766));
    assert.equal(orders.length, 1);
    const order = orders[0];
    assert.equal(order.p_destination_city, "Hargeisa");
    assert.equal(order.p_delivery_address, "12 Sample Road");
    assert.match(order.p_notes, /SAHAL.*613333333/);
    assert.equal(legacy.length, 0);
    assert.equal(Object.hasOwn(order, "p_service_fee_pct"), false);
    assert.equal(order.p_expected_goods_cents, 15766);
    assert.equal(order.p_expected_fee_cents, 1261);
    assert.equal(order.p_expected_total_cents, 17027);
    assert.equal(order.p_items.length, 1);
    assert.equal(order.p_items[0].variant, "Color: Navy");
    assert.equal(order.p_items[0].quantity, 3);
    assert.equal(order.p_items[0].unit_price_cny, 350);
    assert.equal(order.p_items[0].exchange_rate, 6.66);
    assert.equal(order.p_items[0].unit_price_usd, 350 / 6.66);
    assert.deepEqual(errors, []);
    console.log("Checkout flow passed at " + width + "px");
  } finally {
    await browser.close();
  }
}

for (const width of [320, 360, 390]) await verify(width);
