const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
const api = createRequire(resolve(__dirname, "../apps/api/package.json"));
const { chromium } = api("playwright");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("http://127.0.0.1:4175/publish-setup");
      const dialog = page.getByRole("dialog");
      await dialog.getByText("Check your suite").waitFor();
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.getByText("Review proposed files").waitFor();
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.getByRole("button", { name: "Run virtual checks" }).click();
      await dialog.getByText("Static validation found 1 test.").waitFor();
      await dialog.getByRole("button", { name: "Continue" }).click();
      await dialog.getByLabel("GitHub repository").selectOption("alice/tests");
      await dialog.getByRole("button", { name: "Preview GitHub changes" }).click();
      await dialog.getByText(/existing files will be replaced/).waitFor();
      const publish = dialog.getByRole("button", { name: "Create pull request" });
      assert(await publish.isDisabled());
      await dialog.getByLabel("I reviewed the proposed changes").check();
      await publish.click();
      await dialog.getByRole("link", { name: "Review pull request" }).waitFor();
      assert.equal(await dialog.getByRole("link", { name: "Review pull request" }).getAttribute("href"), "https://github.com/alice/tests/pull/1");
      await dialog.getByRole("link", { name: "Open test run dialog" }).waitFor();
      assert.deepEqual(errors, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.close();
      console.log("Publishing wizard passed at", width);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
