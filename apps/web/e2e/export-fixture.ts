import { test as base, expect } from "@playwright/test";
import { stat } from "node:fs/promises";
import path from "node:path";

// Exercise the same production files on machines that cannot bind a local port.
// Normal CI and live checks keep their regular server. Offline runs never fall
// through to a real account, realtime channel, payment service or database.
export const test = base.extend({
  page: async ({ page }, providePage) => {
    if (process.env.E2E_OFFLINE === "1") {
      const root = path.resolve("out");
      await page.routeWebSocket("**/*", () => {});
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== "https://export.invalid") return route.abort();
        let file = path.resolve(root, "." + decodeURIComponent(url.pathname));
        if (!file.startsWith(root + path.sep) && file !== root) return route.abort();
        const info = await stat(file).catch(() => null);
        if (!info) return route.fulfill({ status: 404, body: "" });
        if (info.isDirectory()) file = path.join(file, "index.html");
        await route.fulfill({ path: file });
      });
    }
    await providePage(page);
  },
});
export { expect };
