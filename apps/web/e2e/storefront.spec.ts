import { test, expect } from "./export-fixture";

test("brand and marketplace logos stay compact with full-size tap targets", async ({ page }) => {
  await page.goto("/");
  for (const width of [1280, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const logos = page.locator(".sf-brand img, .market-strip img");
    await expect(logos).toHaveCount(5);
    for (const logo of await logos.all()) {
      const { rendered, tapWidth, tapHeight, marketplace } = await logo.evaluate(img => {
        const link = img.closest("a")!.getBoundingClientRect();
        return { rendered: img.getBoundingClientRect().width, tapWidth: link.width,
          tapHeight: link.height, marketplace: !!img.closest(".market-strip") };
      });
      expect(rendered).toBeGreaterThan(0);
      expect(rendered).toBeLessThanOrEqual(marketplace ? 36 : width <= 768 ? 48 : 60);
      expect(Math.min(tapWidth, tapHeight)).toBeGreaterThanOrEqual(44);
    }
    const rows = await page.locator(".market-strip a").evaluateAll(links => links.map(a => a.getBoundingClientRect().top));
    expect(new Set(rows).size).toBe(1);
  }
});

test("mobile navigation and quote dialog work with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Toggle menu" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(page.getByPlaceholder(/paste a link/i)).toHaveCount(0);
  await menu.click();
  await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "How it works" }).click();
  await expect(page.locator("#how-it-works")).toBeInViewport();
  await expect(menu).toHaveAttribute("aria-expanded", "false");

  await page.goto("/business/");
  const request = page.getByRole("button", { name: "Request a B2B quote" });
  await request.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#q-desc")).toBeVisible();
  await expect(dialog.locator("#q-url")).toHaveCount(0);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(request).toBeFocused();
});

test("the guide, shipping links and help work on the same page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByText("How it works").click();
  const inspection = page.getByRole("button", { name: /pay locally/i });
  await inspection.click();
  await expect(inspection).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#step-1")).toContainText("ZAAD");
  await expect(page.locator(".parcel-scene")).toHaveAttribute("data-step", "1");
  await page.getByRole("button", { name: /follow your delivery/i }).click();
  await expect(page.locator("#how-it-works a")).toHaveAttribute("href", /^\/track\/?$/);
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("button", { name: /choose what you need/i })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".parcel-scene")).toHaveAttribute("data-step", "0");
  await page.getByRole("button", { name: "Previous step" }).click();
  await expect(page.locator(".parcel-scene")).toHaveAttribute("data-step", "2");
  await expect(page.locator("#how-it-works a")).toHaveAttribute("href", /^\/track\/?$/);
  await page.getByRole("link", { name: /air freight/i }).click();
  await expect(page.locator("#shipping")).toBeInViewport();
  await page.locator("#help").scrollIntoViewIfNeeded();
  const question = page.getByRole("button", { name: "How do I pay?" });
  await question.click();
  await expect(question).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#faq-1")).toBeVisible();
  await question.click();
  await expect(question).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("link", { name: "Back to top" }).click();
  await expect(page.locator("#home h1")).toBeInViewport();
});

test("the public fee explanation shows no percentage schedule in either language", async ({ page }) => {
  await page.goto("/help/");
  const answer = page.locator("#faq-2");
  await page.getByRole("button", { name: "How much is the service fee?" }).click();
  await expect(answer).toContainText("in US dollars");
  await expect(answer).not.toContainText(/%|\$500|\$2,000/);
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await expect(answer).toContainText("doolar");
  await expect(answer).not.toContainText(/%|\$500|\$2,000/);
});

test("each store opens its own quote", async ({ page }) => {
  for (const id of ["1688", "alibaba", "yiwugo", "chinagoods"]) {
    await page.goto("/");
    await page.locator('.market-strip a[href$="mp=' + id + '"]').click();
    await expect(page.locator("#q-mp")).toHaveValue(id);
  }
});

test("marketplace choice survives navigation and language changes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /quote from Alibaba.com/i }).click();
  await expect(page.locator("#q-mp")).toHaveValue("alibaba");
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await expect(page.locator("#q-mp")).toHaveValue("alibaba");
  await expect(page.locator("#main h1")).toContainText("Hel qiime");
  await page.getByRole("navigation", { name: "Liiska guud" }).getByText("Rarka").click();
  await expect(page.locator("#shipping")).toBeInViewport();
  await expect(page.locator("#shipping")).toContainText("25–40 maalmood");
});

test("a quote keeps the product, marketplace and contact details across a failed submit", async ({ page }) => {
  // This test only submits against the isolated export, even if a live URL
  // was also supplied. All external traffic is blocked by the fixture.
  test.skip(process.env.E2E_OFFLINE !== "1", "isolated export only");
  const requests: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/sourcing_requests**", async (route) => {
    if (route.request().method() !== "POST") return route.abort();
    requests.push(route.request().postDataJSON());
    return route.fulfill(requests.length === 1
      ? { status: 400, json: { message: "internal error" } }
      : { status: 201, body: "" });
  });
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto("/");
  await page.getByRole("link", { name: "Get a free quote", exact: true }).click();
  await expect(page.locator("#q-url")).toHaveCount(0);
  await page.locator("#q-desc").fill("Blue cotton T-shirts https://detail.1688.com/offer/123.html");
  await expect(page.locator("#q-mp option:checked")).toContainText("1688");
  await page.locator("#q-qty").fill("40");
  await page.locator("#q-name").fill("Example customer");
  await page.locator("#q-phone").fill("+252610000000");
  await page.locator("#q-city").fill("Mogadishu");
  const submit = page.locator("button[type=submit]");
  await submit.click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Check your connection");
  await submit.click();
  await expect(page.getByText("Request received!")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[1]).toMatchObject({ marketplace: "1688", product_url: "https://detail.1688.com/offer/123.html", destination_city: "Mogadishu", quantity: 40,
    product_description: expect.stringContaining("Example customer"), status: "pending" });
});

test("a description alone is enough to request a quote", async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "isolated export only");
  const requests: Record<string, unknown>[] = [];
  await page.route("**/rest/v1/sourcing_requests**", async route => {
    if (route.request().method() !== "POST") return route.abort();
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, body: "" });
  });
  await page.goto("/quote/");
  await page.locator("#q-desc").fill("Orange cotton shirts");
  await page.locator("#q-name").fill("Example customer");
  await page.locator("#q-phone").fill("+252610000000");
  await page.locator("#q-city").fill("Hargeisa");
  await page.getByRole("button", { name: "Request Quote" }).click();
  await expect(page.getByText("Request received!")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    marketplace: null, product_url: "", destination_city: "Hargeisa",
    product_description: expect.stringContaining("Orange cotton shirts"),
  });
});

test("all public routes fit small screens in both languages", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/quote/", "/track/", "/business/", "/about/", "/help/", "/shipping/", "/how-it-works/"]) {
    await page.goto(path);
    await expect(page.locator("main h1")).toHaveCount(1);
    for (const locale of ["so", "en"]) {
      await page.locator("header .sf-lang").click();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      const overflow = await page.evaluate(() =>
        Array.from(document.querySelectorAll("a, button, main h1, main h2, input, select, textarea")).some(el => {
          const box = el.getBoundingClientRect();
          return box.width && (box.left < -1 || box.right > window.innerWidth + 1);
        })
      );
      expect(overflow, path + " " + locale).toBe(false);
    }
  }
});

test("staff see a true zero and can drill into the current status window", async ({ page }) => {
  test.skip(process.env.E2E_OFFLINE !== "1", "isolated export only");
  const user = { id: "00000000-0000-0000-0000-000000000001", email: "qa@example.invalid",
    role: "authenticated", user_metadata: { full_name: "Example staff" } };
  await page.addInitScript((account) => {
    localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
      access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: account, token_type: "bearer",
    }));
  }, user);
  await page.route("https://*.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    const role = "super_admin";
    const json = url.pathname.endsWith("/auth_context")
      ? { role, is_staff: true, is_super_admin: true, active: true, authenticated: true }
      : url.pathname.includes("/auth/v1/user") ? user : url.pathname.endsWith("profiles") ? [{ role }] : [];
    await route.fulfill({ json, headers: { "content-range": "*/0", "access-control-expose-headers": "content-range" } });
  });
  await page.goto("/admin/");
  const chart = page.getByRole("link", { name: "View all orders", exact: true });
  await expect(chart).toHaveText(/0\s*total/i);
  await expect(page.getByText("No orders in this window.")).toBeVisible();
  await page.getByRole("button", { name: "30d", exact: true }).click();
  await expect.poll(async () => {
    const from = new URL(await chart.getAttribute("href") ?? "/", page.url()).searchParams.get("from");
    return from && Math.round((Date.now() - Date.parse(from)) / 86_400_000);
  }).toBe(30);
});

test("new quotes offer only unified markets; historical quote links still work", async ({ page }) => {
  await page.goto("/quote/");
  const select = page.locator("#q-mp");
  await expect(select.locator("option")).toHaveCount(5);
  expect(await select.locator("option").evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toEqual(["", "1688", "alibaba", "yiwugo", "chinagoods"]);
  await page.goto("/quote/?mp=taobao");
  await expect(select).toHaveValue("taobao");
  await expect(select.locator("option:checked")).toContainText("Existing link");
  await page.goto("/quote/?mp=dollarstore");
  await expect(select).toHaveValue("dollarstore");
  await expect(select.locator("option:checked")).toContainText("Existing link");
});

test("old guide route renders the unified step-by-step journey", async ({ page }) => {
  await page.goto("/how-it-works/");
  await expect(page.getByRole("heading", { level: 1, name: "From Yiwu to your door." })).toBeVisible();
  await expect(page.getByRole("button", { name: /choose what you need/i })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("button", { name: /pay locally/i })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("button", { name: /follow your delivery/i })).toHaveAttribute("aria-expanded", "true");
});
