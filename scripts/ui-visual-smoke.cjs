const { createRequire } = require("node:module");
const { mkdirSync } = require("node:fs");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const apiRequire = createRequire(resolve(__dirname, "../apps/api/package.json"));
const { chromium } = apiRequire("playwright");
const base = process.env.UI_BASE_URL || "http://localhost:3000";
const executablePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const output = resolve(__dirname, "../docs/qa-preview");
mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  const results = [];
  try {
    for (const viewport of [{width:1440,height:900}, {width:390,height:844}]) {
      const page = await browser.newPage({ viewport });
      const failures = [];
      page.on("response", response => {
        if (response.status() >= 400) failures.push(response.status() + " " + new URL(response.url()).pathname);
      });
      page.on("pageerror", error => failures.push("Page error: " + error.message));
      for (const screen of ["sign-in", "sign-up"]) {
        await page.goto(base + "/" + screen, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: screen === "sign-in" ? "Sign in" : "Create an account", exact: true }).first().waitFor();
        await page.waitForTimeout(1800);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        assert.equal(overflow, false, screen + " has horizontal overflow");
        await page.screenshot({ path: resolve(output, screen + "-" + viewport.width + ".png"), fullPage: true });
        results.push({ screen, viewport: viewport.width, text: (await page.locator("body").innerText()).slice(0,700), failures: failures.splice(0) });
      }
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify(results, null, 2));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
