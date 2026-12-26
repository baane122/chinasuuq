import type { Page } from "@playwright/test";
import { test, expect } from "./export-fixture";
import { defaults, WHATSAPP_KEY, type WhatsAppTemplates } from "../src/lib/whatsappTemplates";

const user = { id: "00000000-0000-0000-0000-000000000001", email: "staff@example.invalid", role: "authenticated" };
const orderId = "00000000-0000-0000-0000-000000000002";
const sample: WhatsAppTemplates = {
  ...defaults,
  support: { en: "Customer help", so: "Caawimaad" },
  product: { en: "Quote for {product}", so: "Qiimaha {product}" },
  order: { en: "Order {reference} / {status}", so: "Dalab {reference} / {status}" },
};
type Row = { value: WhatsAppTemplates; updated_at: string };
async function setup(page: Page, mode: "publisher" | "staff" | "customer" = "publisher", initial?: WhatsAppTemplates) {
  const role = mode === "publisher" ? "super_admin" : "staff";
  if (mode !== "customer") {
    await page.addInitScript(account => localStorage.setItem("sb-athkmrvsaijwgsyvwrbp-auth-token", JSON.stringify({
      access_token: "offline", refresh_token: "offline", expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: account, token_type: "bearer",
    })), user);
  }
  const writes: WhatsAppTemplates[] = [];
  let row: Row | null = initial ? { value: initial, updated_at: "2026-12-20T10:00:00Z" } : null;
  const external: string[] = [];
  page.on("request", req => { if (req.url().startsWith("https://wa.me/")) external.push(req.url()); });
  await page.route("https://*.supabase.co/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const endpoint = url.pathname.split("/").at(-1);
    let json: unknown = [];
    if (endpoint === "auth_context") json = {
      role, is_staff: true, is_super_admin: role === "super_admin", active: true, authenticated: true,
    };
    if (endpoint === "user") json = user;
    if (endpoint === "profiles") json = { role };
    if (endpoint === "staff_profiles") json = [{ role: "warehouse_staff", is_super_admin: false }];
    if (endpoint === "admin_orders_view") json = [{
      id: orderId, reference: "CS-1234", customer_phone: "+1 202 555 0147", customer_name: "Example customer",
      status: "shipped", payment_status: "pending", shipping_method: "air", created_at: "2026-12-20T09:00:00Z",
    }];
    if (endpoint === "whatsapp_templates") {
      if (req.method() === "GET") {
        expect(url.searchParams.get("key")).toBe("eq." + WHATSAPP_KEY);
        json = row ? [row] : [];
      } else {
        expect(mode).toBe("publisher");
        const body = req.postDataJSON();
        expect(body).not.toHaveProperty("updated_at");
        if (req.method() === "POST") {
          expect(row).toBeNull();
          expect(body.key).toBe(WHATSAPP_KEY);
        } else {
          expect(req.method()).toBe("PATCH");
          expect(url.searchParams.get("key")).toBe("eq." + WHATSAPP_KEY);
          if (url.searchParams.get("updated_at") !== "eq." + row?.updated_at) return route.fulfill({ json: [] });
        }
        writes.push(body.value);
        row = { value: body.value, updated_at: "2026-12-21T11:00:0" + writes.length + "Z" };
        json = [row];
      }
    }
    return route.fulfill({ json, headers: { "content-range": "*/1", "access-control-expose-headers": "content-range" } });
  });
  return { writes, external, conflict: () => { row = { value: sample, updated_at: "2026-12-23T10:00:00Z" }; } };
}

test.beforeEach(() => test.skip(process.env.E2E_OFFLINE !== "1", "Synthetic users and local export only"));

test("a bilingual draft survives reload, validates, publishes only after confirmation and detects a concurrent edit", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const fixture = await setup(page);
  await page.goto("/admin/whatsapp/");
  const field = page.getByRole("textbox", { name: "Message", exact: true });
  const publish = page.getByRole("button", { name: "Publish changes" });
  const confirm = page.getByRole("button", { name: "Publish templates" });
  await expect(field).toBeEditable();
  await field.fill("Review ");
  await expect(page.getByText("Include {items} in this message.")).toBeVisible();
  await expect(publish).toBeDisabled();
  await page.getByRole("button", { name: /items/ }).click();
  const preview = page.getByRole("region", { name: "Message preview" });
  const card = preview.getByRole("figure", { name: "Basket photo example" });
  await expect(card).toContainText("Solar garden lights");
  await expect(card.getByText("Service fee", { exact: true })).toBeVisible();
  await expect(preview).not.toContainText("%");
  await expect(card).toContainText("$22.04");
  await expect(card).toContainText("$297.49");
  await expect(preview).toContainText("Review 20 × Solar garden lights");
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.locator('img[src*="/images/picks/"]').evaluateAll(
    photos => photos.filter(img => (img as HTMLImageElement).naturalWidth > 0).length
  )).toBe(3);
  await page.getByRole("button", { name: "Soomaali", exact: true }).click();
  await field.fill("Hubi {items} {total}");
  await expect(preview).toContainText("Hubi 20 × Nalalka beerta");
  await expect(preview).toContainText("$26.97 $297.49");
  await expect(card.getByText("Khidmadda", { exact: true })).toBeVisible();
  await expect(preview).not.toContainText("%");
  expect(await page.locator(".admin-body").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await page.getByRole("button", { name: "Resume draft" }).click();
  await expect(field).toHaveValue("Review {items}");
  await publish.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(fixture.writes).toHaveLength(0);
  await publish.click();
  await confirm.click();
  await expect(page.getByText("Templates published. No messages were sent.")).toBeVisible();
  expect(fixture.writes[0].basket).toEqual({ en: "Review {items}", so: "Hubi {items} {total}" });
  await field.fill("Check {items}");
  await publish.click();
  await confirm.click();
  await expect(publish).toBeDisabled();
  await expect.poll(() => fixture.writes.length).toBe(2);
  await field.fill("Another {items}");
  fixture.conflict();
  await publish.click();
  await confirm.click();
  await expect(page.getByText(/Templates changed or access was revoked/)).toBeVisible();
  await expect(publish).toBeDisabled();
  expect(fixture.writes).toHaveLength(2);
  expect(fixture.external).toHaveLength(0);
});

test("staff can preview their customer’s order in either language without publishing or sending", async ({ page }) => {
  const fixture = await setup(page, "staff", sample);
  await page.goto("/admin/whatsapp/");
  await expect(page.getByText(/Read only/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Publish changes" })).toBeDisabled();
  await page.goto("/admin/orders/?open=" + orderId);
  const dialog = page.getByRole("dialog", { name: "Order CS-1234" });
  const link = dialog.getByRole("link", { name: "Open WhatsApp" });
  await expect(dialog).toBeVisible();
  await expect(link).toHaveCount(0);
  await dialog.getByRole("button", { name: "WhatsApp", exact: true }).click();
  await expect(dialog.getByText("Order CS-1234 / shipped")).toBeVisible();
  await dialog.getByLabel("Message language").selectOption("so");
  await expect(dialog.getByText("Dalab CS-1234 / la diray")).toBeVisible();
  const href = new URL((await link.getAttribute("href"))!);
  expect(href.origin + href.pathname).toBe("https://wa.me/12025550147");
  expect(href.searchParams.get("text")).toBe("Dalab CS-1234 / la diray");
  expect(fixture.writes).toHaveLength(0);
  expect(fixture.external).toHaveLength(0);
});

test("the website loads public support and product copy in the customer’s language", async ({ page }) => {
  const fixture = await setup(page, "customer", sample);
  await page.addInitScript(() => localStorage.setItem("chinasuuq-locale", "so"));
  await page.goto("/quote/?product=pick-earbuds");
  const product = page.locator('main a[href^="https://wa.me/"]').first();
  await expect(product).toHaveAttribute("href", /text=Qiimaha%20Sameecado/);
  await expect(page.locator('footer a[href^="https://wa.me/"]').first()).toHaveAttribute("href", /text=Caawimaad/);
  expect(fixture.external).toHaveLength(0);
  expect(fixture.writes).toHaveLength(0);
});

test("a missing templates database allows local drafts while preventing publication", async ({ page }) => {
  const fixture = await setup(page);
  await page.route("**/rest/v1/whatsapp_templates**", route => route.fulfill({ status: 404, json: { code: "PGRST205" } }));
  await page.goto("/admin/whatsapp/");
  await expect(page.getByText(/database needs setup/)).toBeVisible();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Please review {items}");
  await expect(page.getByText("Draft saved on this device")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish changes" })).toBeDisabled();
  await page.goto("/help/");
  const contact = page.locator('main a[href^="https://wa.me/"]').first();
  await expect(contact).toHaveAttribute("href", /text=Hello%20ChinaSuuq/);
  expect(fixture.writes).toHaveLength(0);
});
