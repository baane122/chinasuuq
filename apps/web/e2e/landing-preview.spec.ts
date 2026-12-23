import { test, expect } from "./export-fixture";

test("the home page tour shows the new shop separately from the Android download", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator("header a[download]")).toHaveAttribute("href", /chinasuuq\.apk\?build=\d+/);
  const open = page.getByRole("button", { name: "Preview app" });
  const dialog = page.getByRole("dialog");
  await open.click();
  await expect(dialog).toBeVisible();
  for (const name of ["home", "camera", "basket", "tracking", "home"]) {
    const screen = dialog.locator("img");
    await expect(screen).toHaveAttribute("src", `/images/unified/${name}-en.webp`);
    await expect.poll(() => screen.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
  }
  await page.keyboard.press("ArrowLeft");
  await expect(dialog.locator("h2")).toHaveText("Explore the shop");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test("the Somali tour stays usable on a narrow screen and keeps the product quote action", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await page.getByRole("button", { name: "Daawo abka" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["home", "camera", "basket", "tracking"]) {
    await expect(dialog.locator("img")).toHaveAttribute("src", `/images/unified/${name}-so.webp`);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Kan xiga" }).click();
  }
  await dialog.getByRole("button", { name: "Xir" }).click();
  await page.locator(".sf-front-products button").first().click();
  await expect(dialog.getByRole("link")).toHaveAttribute("href", /quote\/\?product=pick-.+&qty=1$/);
});
