// Run from the repository with a path to an Expo single-page web export.
// All traffic is intercepted. Guest routes exercise their real sign-in guards.
import { chromium } from "@playwright/test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const mobile = fileURLToPath(new URL("../apps/mobile/", import.meta.url));
const root = resolve(process.argv[2] ?? join(mobile, "dist"));
const shell = join(root, "index.html");
assert.ok(statSync(shell).isFile(), "Expected an Expo web export");
const [pick] = JSON.parse(readFileSync(join(mobile, "src/lib/picksData.json"), "utf8"));
const routes = readdirSync(join(mobile, "app"), { recursive: true })
  .filter(file => file.endsWith(".tsx") && !file.endsWith("_layout.tsx"))
  .map(file => file.split(sep).filter(part => !part.startsWith("(")).join("/")
    .replace(/(?:^|\/)index\.tsx$/, "").replace(/\.tsx$/, "")
    .replace("+not-found", "no-such-path").replace("[marketplace]", "1688")
    .replace("product/[id]", "product/" + pick.id).replace("[id]", "local-audit"));
assert.ok(routes.includes("home") && routes.includes("cart/checkout"));
const origin = "https://mobile-export.invalid";
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined,
  args: (process.env.PLAYWRIGHT_EXTRA_ARGS ?? "").split(/\s+/).filter(Boolean),
});
const errors = new Set();
try {
  const context = await browser.newContext({ viewport: { width: 360, height: 760 }, serviceWorkers: "block" });
  await context.routeWebSocket("**/*", () => {});
  await context.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== "GET") return route.abort();
    if (request.resourceType() === "document") return route.fulfill({ path: shell });
    const path = resolve(root, "." + decodeURIComponent(url.pathname));
    if (!path.startsWith(root + sep) || !statSync(path, { throwIfNoEntry: false })?.isFile()) {
      errors.add("Missing local asset " + url.pathname);
      return route.abort();
    }
    return route.fulfill({ path });
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.add(page.url() + " " + error.message));
  for (const route of routes) {
    try {
      await page.goto(origin + "/" + route);
      await page.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 7500 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // Wait through the initial route and auth transitions before measuring.
      await page.waitForTimeout(350);
      const body = await page.locator("body").innerText();
      assert.ok(body.trim(), "Empty document");
      assert.doesNotMatch(body, /something went wrong|minified react error|unexpected error/i);
      if (route !== "no-such-path") assert.doesNotMatch(body, /^page not found/i);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "Horizontal overflow");
      const actual = new URL(page.url()).pathname;
      if (route === "cart/checkout") assert.equal(actual, "/login");
      else if (!route) assert.equal(actual, "/onboarding");
      else assert.equal(actual, "/" + route);
      if (route === "product/" + pick.id) assert.ok(body.includes(pick.title));
      console.log("/" + route, "→", actual);
    } catch (error) {
      errors.add("/" + route + " " + error.message);
    }
  }
} finally {
  await browser.close();
}
assert.equal(errors.size, 0, [...errors].join("\n"));
console.log(routes.length + " mobile routes passed on the isolated Expo web export.");
