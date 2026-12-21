const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const api = createRequire(resolve(__dirname, "../apps/api/package.json"));
const { chromium } = api("playwright");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  try {
    const page = await browser.newPage();
    const projectId = "11111111-1111-4111-8111-111111111111";
    const job = { id: "job-1", projectId, status: "in_progress", pagesCrawled: 3, pagesFound: 8 };
    let polls = 0;
    await page.route("**/api/crawler/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      let body = [];
      if (path.endsWith("/crawl/latest")) body = job;
      else if (path.endsWith("/crawl/jobs/job-1")) {
        polls++;
        body = polls === 1 ? { ...job, pagesCrawled: 6 } : { ...job, status: "completed", pagesCrawled: 8 };
      }
      await route.fulfill({ json: body });
    });
    await page.goto("http://127.0.0.1:4175/crawler?projectId=" + projectId);
    const bar = page.getByRole("progressbar", { name: "Crawl progress" });
    await bar.waitFor();
    await page.waitForFunction(() => document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") === "20");
    await page.waitForFunction(() => document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow") === "100");
    assert(polls >= 2);
    console.log("Persisted progress restored and updated with the live feed offline.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
