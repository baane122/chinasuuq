import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { test, expect } from "./export-fixture";
import apk from "../../mobile/apk-manifest.json";
import { stubTracking, stubOffline, trackingRow } from "./helpers";

/**
 * /track — the public order-tracking page, in a real browser against the real
 * static export (`out/`, served the way Vercel serves it).
 *
 * The offline `verify:track` suite can only exercise the classifier. These tests
 * cover the wiring around it: which state the page paints, what the customer is
 * told, and — the bug that started this — that an unreachable server is never
 * drawn as "order not found".
 *
 * Every Supabase call is intercepted, so the suite is deterministic and offline.
 */

test.describe("/track", () => {
  test("renders the search affordance and gates the button on input", async ({ page }) => {
    const response = await page.goto("/track/", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);

    await expect(page).toHaveTitle(/ChinaSuuq/i);
    await expect(page.getByRole("heading", { name: /where'?s my order/i })).toBeVisible();

    const input = page.getByLabel("Order reference");
    const button = page.getByRole("button", { name: /^Track$/i });
    await expect(input).toBeVisible();
    await expect(button).toBeDisabled();

    await input.fill("   "); // whitespace only is still "empty"
    await expect(button).toBeDisabled();

    await input.fill("CS-2026-00125");
    await expect(button).toBeEnabled();
  });

  test("a known reference renders the order and its timeline", async ({ page }) => {
    await stubTracking(page, [trackingRow()]);
    await page.goto("/track/");
    await page.getByLabel("Order reference").fill("CS-2026-00125");
    await page.getByRole("button", { name: /^Track$/i }).click();

    await expect(page.getByText("CS-2026-00125").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/mogadishu/i).first()).toBeVisible();
    await expect(page.getByText(/order not found/i)).toHaveCount(0);
    await expect(page.getByText(/could not reach the server/i)).toHaveCount(0);
  });

  test("an unknown reference says 'not found' — and never 'could not reach'", async ({
    page,
  }) => {
    await stubTracking(page, []);
    await page.goto("/track/");
    await page.getByLabel("Order reference").fill("NO-SUCH-ORDER");
    await page.getByRole("button", { name: /^Track$/i }).click();

    await expect(page.getByText(/order not found/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/could not reach the server/i)).toHaveCount(0);
  });

  test("a dead network says 'could not reach the server', never 'not found'", async ({
    page,
  }) => {
    await stubOffline(page);
    await page.goto("/track/");
    await page.getByLabel("Order reference").fill("CS-2026-00125");
    await page.getByRole("button", { name: /^Track$/i }).click();

    await expect(page.getByText(/could not reach the server/i)).toBeVisible({
      timeout: 20_000,
    });
    // The regression this suite exists for: the page used to answer "Order not
    // found" for both, telling a paid customer their order did not exist.
    await expect(page.getByText(/order not found/i)).toHaveCount(0);
  });

  test("a 5xx from the gateway is unreachable, not not-found", async ({ page }) => {
    await page.route("**/rest/v1/order_tracking_public**", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: "{}" })
    );
    await page.goto("/track/");
    await page.getByLabel("Order reference").fill("CS-2026-00125");
    await page.getByRole("button", { name: /^Track$/i }).click();

    await expect(page.getByText(/could not reach the server/i)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/order not found/i)).toHaveCount(0);
  });

  test("pressing Enter searches the same way the button does", async ({ page }) => {
    await stubTracking(page, []);
    await page.goto("/track/");
    const input = page.getByLabel("Order reference");
    await input.fill("NO-SUCH-ORDER");
    await input.press("Enter");
    await expect(page.getByText(/order not found/i)).toBeVisible({ timeout: 15_000 });
  });

  test("offers the header, footer and the WhatsApp escape hatch", async ({ page }) => {
    await page.goto("/track/");
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();
    await expect(page.locator('a[href*="wa.me"]').first()).toHaveAttribute("href", /wa\.me\/\d+/);
  });

  test("the APK download is offered from the public site", async ({ page }) => {
    await page.goto("/");
    const url = "/app/chinasuuq.apk?build=" + apk.androidVersionCode;
    for (const section of ["header .sf-tools", "#download"]) {
      const link = page.locator(section + " a[download]");
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", url);
    }
    await expect(page.locator("#download small")).toContainText(apk.appVersion);
    await expect(page.locator("#download small")).toContainText((apk.bytes / 1_000_000).toFixed(1) + " MB");
  });

  test("the Android button downloads the complete signed APK recorded in the release manifest", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#download");
    const link = page.locator("#download a[download]");
    const path = "/app/chinasuuq.apk";
    await expect(link).toHaveAttribute("href", path + "?build=" + apk.androidVersionCode);
    // The isolated fixture intercepts pages but Chromium cancels intercepted
    // downloads. CI and live tests use the real HTTP download stream.
    const stream = process.env.E2E_OFFLINE === "1"
      ? createReadStream("out" + path)
      : await Promise.all([page.waitForEvent("download"), link.click()])
          .then(([download]) => download.createReadStream());
    const digest = createHash("sha256");
    let bytes = 0;
    for await (const chunk of stream) {
      bytes += chunk.length;
      digest.update(chunk);
    }
    expect(bytes).toBe(apk.bytes);
    expect(digest.digest("hex")).toBe(apk.sha256);
  });
});
