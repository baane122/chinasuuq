// Start Expo Web on localhost first. Use PORT to override its default port.
// Playwright is already a development dependency of the web workspace.
import { createRequire } from "node:module";
import { strict as assert } from "node:assert";

const { chromium } = createRequire(new URL("../apps/web/package.json", import.meta.url))("@playwright/test");
const origin = "http://localhost:" + Number(process.env.PORT ?? 8081);
const tabs = ["home", "categories", "basket", "orders", "account"];
const cases = [
  [320, 568, "en"], [360, 740, "so"], [375, 812, "en"], [390, 844, "en"],
  [393, 852, "so"], [430, 932, "en"], [768, 1024, "en"], [1024, 1366, "so"],
  [812, 375, "en"],
];

async function check(page, width, locale) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin || !url.protocol.startsWith("http")
      ? route.continue()
      : route.fulfill({ contentType: "application/json", body: "[]" });
  });
  await page.addInitScript(language => {
    localStorage.setItem("chinasuuq-locale", language);
    localStorage.setItem("chinasuuq-onboarding-seen", "1");
  }, locale);
  await page.goto(origin + "/home", { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.getByTestId("dock-home").waitFor({ timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  for (const [step, tab] of [...tabs, "home"].entries()) {
    if (step) await page.getByTestId("dock-" + tab).tap();
    await page.waitForFunction(name => {
      const chosen = document.querySelector('[data-testid="dock-' + name + '"]');
      const highlight = document.querySelector('[data-testid="dock-selection"]');
      if (!highlight || chosen?.getAttribute("aria-selected") !== "true") return false;
      const a = chosen.getBoundingClientRect(), b = highlight.getBoundingClientRect();
      return location.pathname.endsWith("/" + name) &&
        Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5;
    }, tab, { timeout: 10000 });
    const snapshot = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('[role=tablist] [data-testid^="dock-"]')];
      return {
        width: document.documentElement.scrollWidth,
        selected: controls.filter(node => node.getAttribute("aria-selected") === "true").length,
        items: controls.map(node => {
          const box = node.getBoundingClientRect();
          const label = node.querySelector("[dir=auto]");
          return {
            name: node.dataset.testid.slice(5),
            fits: box.width >= 44 && box.height >= 44 && box.left > 0 &&
              box.right < innerWidth && box.bottom < innerHeight &&
              !!label && label.scrollWidth <= label.clientWidth + 1,
          };
        }),
      };
    });
    assert.equal(snapshot.width, width);
    assert.equal(snapshot.selected, 1);
    assert.deepEqual(snapshot.items, tabs.map(name => ({ name, fits: true })));
  }
  assert.deepEqual(errors, []);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  for (const [width, height, locale] of cases) {
    const page = await browser.newPage({
      viewport: { width, height }, isMobile: true, hasTouch: true,
      reducedMotion: width === 360 || width === 390 ? "no-preference" : "reduce",
    });
    try {
      await check(page, width, locale);
      console.log("Passed", width, height, locale);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
