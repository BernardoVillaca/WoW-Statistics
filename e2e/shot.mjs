// One page: screenshot plus layout shift, sideways overflow and console errors.
//   node e2e/shot.mjs <url> <out.png> [width=1280] [height=860] [fullPage=1]
import { chromium } from "playwright-core";

const [, , url, out, width = "1280", height = "860", full = "1"] = process.argv;
if (!url || !out) {
  console.error("usage: node e2e/shot.mjs <url> <out.png> [width] [height] [fullPage 1|0]");
  process.exit(2);
}
const CHROME =
  process.env.CHROME_PATH ??
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome");

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) } });
await context.addInitScript(() => {
  window.__cls = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__cls += entry.value;
  }).observe({ type: "layout-shift", buffered: true });
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (err) => errors.push(String(err)));
page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
const started = Date.now();
const res = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
const loadMs = Date.now() - started;
await page.waitForTimeout(600);
const cls = await page.evaluate(() => window.__cls);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (full === "1") {
  // Scroll through like a reader so lazy-loaded images below the fold are in the screenshot.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}
// SELECTOR=... screenshots just that element (e.g. one card) instead of the page.
if (process.env.SELECTOR) await page.locator(process.env.SELECTOR).first().screenshot({ path: out });
else await page.screenshot({ path: out, fullPage: full === "1" });
console.log(`${res.status()} load=${loadMs}ms cls=${cls.toFixed(4)} overflow=${overflow}px ${errors.length ? `errors: ${errors.join(" | ")}` : "no errors"}`);
await browser.close();
