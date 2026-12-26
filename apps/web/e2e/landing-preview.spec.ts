import { test, expect } from "./export-fixture";

test("the home page tour shows the new shop separately from the Android download", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".sf-tools a[download]")).toHaveAttribute("href", /chinasuuq\.apk\?build=\d+/);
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

test("the Somali tour stays usable on a narrow screen and keeps the sourcing action", async ({ page }) => {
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
  await expect(page.locator(".market-primary")).toHaveAttribute("href","/quote/");
});

test("the parcel sequence responds to scroll and motion controls", async ({ page }) => {
  await page.setViewportSize({width:1280,height:800});
  await page.goto("/");
  await page.getByRole("button",{name:"Pause animation"}).click();
  await expect(page.locator(".market-jet")).toHaveCSS("animation-play-state","paused");
  await page.getByRole("button",{name:"Play animation"}).click();
  for(const [progress,step] of [[0,"0"],[.5,"1"],[1,"2"]] as const) {
    await page.locator("#how-it-works").evaluate((el,amount)=>{
      window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-74+(el.clientHeight-window.innerHeight+74)*amount,behavior:"instant"});
    },progress);
    await expect(page.locator(".parcel-scene")).toHaveAttribute("data-step",step);
  }
});

test("freight shortcuts and the bilingual method selector agree on the estimate", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".market-pause")).toBeHidden();
  const art = page.locator(".market-portrait");
  await expect.poll(() => art.evaluate(img => (img as HTMLImageElement).currentSrc)).toContain("guangzhou-sm.webp");
  await page.getByRole("link", { name: /sea freight/i }).click();
  const scene = page.locator("#freight-photo");
  await expect(scene).toHaveAttribute("data-method", "sea");
  await expect(scene).toContainText("25–40 days");
  await page.getByRole("button", { name: "Switch language to Somali" }).click();
  await expect(scene).toContainText("25–40 maalmood");
  const air = page.locator(".sf-choices button").first();
  await air.focus();
  await page.keyboard.press("Enter");
  await expect(air).toHaveAttribute("aria-pressed", "true");
  await expect(scene).toHaveAttribute("data-method", "air");
  await expect(scene).toContainText("7–14");
});

test("the hero and its primary controls fit in both languages", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const locale of ["en", "so"]) {
    if (locale === "so") await page.locator(".sf-lang").click();
    for (const width of [320, 360, 390, 768, 820, 960, 1280, 1600]) {
      await page.setViewportSize({ width, height: 800 });
      const issues = await page.evaluate(() => {
        const elements = Array.from(document.querySelectorAll<HTMLElement>(
          ".sf-header .sf-tools > *, .market-actions > :not(dialog), .market-arrival, .market-strip a"
        ));
        return elements.filter(el => {
          const r = el.getBoundingClientRect();
          return r.width && (r.left < -1 || r.right > innerWidth + 1 || r.height < 44 || el.scrollWidth > el.clientWidth + 1);
        }).map(el => el.className || el.innerText);
      });
      expect(issues, locale + " at " + width).toEqual([]);
    }
  }
});
