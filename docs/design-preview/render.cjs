const { createRequire } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const requireApi = createRequire(path.resolve("apps/api/package.json"));
const { chromium } = requireApi("playwright");
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const url = pathToFileURL(path.resolve("docs/design-preview/index.html")).href;
  for (const [view, file] of [["overview", "dashboard.png"], ["onboarding", "onboarding.png"]]) {
    await page.goto(url + "?view=" + view);
    await page.screenshot({ path: path.resolve("docs/design-preview", file), fullPage: true });
  }
  const authUrl = pathToFileURL(path.resolve("docs/design-preview/auth.html")).href;
  for (const view of ["signin", "signup"]) {
    await page.goto(authUrl + "?view=" + view);
    await page.screenshot({ path: path.resolve("docs/design-preview", view + ".png"), fullPage: true });
  }
  await browser.close();
})().catch(error => { console.error(error); process.exitCode = 1; });
