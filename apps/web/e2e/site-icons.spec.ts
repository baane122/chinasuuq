import { test, expect } from "./export-fixture";

test("the storefront and staff login advertise only ChinaSuuq icons", async ({ page }) => {
  for (const route of ["/", "/admin/login/"]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    const links = await page.locator('link[rel="icon"]').evaluateAll(nodes =>
      nodes.map(node => new URL((node as HTMLLinkElement).href).pathname).sort()
    );
    expect(links).toEqual(["/icons/chinasuuq-32.png", "/icons/chinasuuq-96.png"]);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon.png");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.json");
  }

  // Decode the actual exported files, since a missing asset can return HTML.
  const icons = await page.evaluate(async () => {
    const manifest = await (await fetch("/manifest.json")).json();
    const urls = ["/icons/chinasuuq-32.png", "/icons/chinasuuq-96.png", "/apple-touch-icon.png",
      ...manifest.icons.map((icon: { src: string }) => icon.src)];
    return Promise.all(urls.map(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }));
  });
  expect(icons).toEqual([32, 96, 180, 192, 512].map(size => [size, size]));
});
