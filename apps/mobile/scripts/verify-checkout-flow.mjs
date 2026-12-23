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
    const errors = [], orders = [];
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
      } else if (endpoint.endsWith("/rpc/submit_mobile_order") && request.method() === "POST") {
        orders.push(request.postDataJSON());
        json = { id: "00000000-0000-4000-8000-000000000888", total_usd: 165.53, subtotal_usd: 157.65, service_fee_usd: 7.88 };
      }
      return route.fulfill({ json });
    });

    const text = value => page.getByText(value, { exact: true }).last();
    const tap = value => text(value).click();
    await page.goto("https://shop.invalid/home");
    await text("Shop by category").waitFor();
    assert.deepEqual(await page.locator("[role=tab]").allInnerTexts(), ["Home", "Categories", "Basket", "Orders", "Account"]);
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
    await page.getByRole("button", { name: "Close" }).last().click();
    await tap("Categories");
    await text("Shop a market").waitFor();
    await tap("Alibaba.com");
    await text("Find a product").waitFor();
    await tap("Paste link");
    await page.locator("input:visible").last().fill("https://www.alibaba.com/product-detail/test_123456789.html");
    await tap("Draft a request");
    await text("Quote draft").waitFor();
    await page.getByRole("button", { name: "Back" }).last().click();
    await page.getByRole("button", { name: "Close" }).last().click();
    await tap("Basket");
    await text("Your cart is empty").waitFor();
    await tap("Orders");
    await text("My Orders").waitFor();
    await tap("Account");
    await text("Sign In").waitFor();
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
    await tap("Sign In");
    await tap("Buy Now");
    await tap("Review WhatsApp & PDF");
    await text("Print or save PDF").waitFor();
    await text("Open WhatsApp").waitFor();
    await text("Basket estimate").waitFor();
    await page.getByRole("button", { name: "Close" }).last().click();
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
    await page.getByRole("checkbox").last().click();
    await tap("Place Order");
    await text("Order placed!").waitFor();
    assert.equal(orders.length, 1);
    const order = orders[0];
    assert.equal(order.p_destination_city, "Hargeisa");
    assert.equal(order.p_delivery_address, "12 Sample Road");
    assert.match(order.p_notes, /SAHAL.*613333333/);
    assert.equal(order.p_service_fee_pct, null);
    assert.equal(order.p_items.length, 1);
    assert.equal(order.p_items[0].variant, "Color: Navy");
    assert.equal(order.p_items[0].quantity, 3);
    assert.equal(order.p_items[0].unit_price_cny, 350);
    assert.deepEqual(errors, []);
    console.log("Checkout flow passed at " + width + "px");
  } finally {
    await browser.close();
  }
}

for (const width of [320, 360, 390]) await verify(width);
