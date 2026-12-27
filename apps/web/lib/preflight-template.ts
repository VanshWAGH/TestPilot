// Runs in the user's GitHub Actions runner with the same browser and target as the suite.
export const preflightScript = String.raw`const fs = require("node:fs");
const { chromium, firefox, webkit } = require("@playwright/test");
const manifest = require("../testpilot-manifest.json");
const result = {
  status: "passed", code: "OK", message: "Target and literal locators validated.",
  suiteVersion: manifest.suiteVersion, commitSha: process.env.GITHUB_SHA || null,
  runner: { type: process.env.TESTPILOT_RUNNER || "github-hosted", name: process.env.RUNNER_NAME || null, os: process.env.RUNNER_OS || process.platform },
  checkedAt: new Date().toISOString(), checks: []
};
function fail(code, message) {
  if (result.status === "failed") return;
  result.status = "failed"; result.code = code; result.message = message;
}
function challenge(url, title) {
  return url.pathname.split("/").some(part => ["sorry", "captcha", "challenge"].includes(part.toLowerCase())) ||
    /^(unusual traffic|verify (you are|that you are) human|just a moment|captcha)/i.test(title);
}
function targetUrl(base, route) {
  const url = new URL(route || "/", base);
  if (url.origin !== base.origin) throw new Error("Route leaves the configured target origin.");
  return url;
}
async function main() {
  const base = new URL(process.env.BASE_URL || manifest.baseUrl);
  if (!["http:", "https:"].includes(base.protocol)) throw new Error("Target must use HTTP or HTTPS.");
  result.targetOrigin = base.origin;
  const selected = process.env.BROWSER || "chromium";
  const engines = selected === "all" ? ["chromium", "firefox", "webkit"] : [selected];
  for (const engine of engines) {
    if (!["chromium", "firefox", "webkit"].includes(engine)) throw new Error("Unsupported browser.");
    const browser = await ({ chromium, firefox, webkit })[engine].launch();
    try {
      const page = await browser.newPage();
      for (const item of manifest.pages) {
        const target = targetUrl(base, item.route);
        const entry = { file: item.file, browser: engine, route: target.pathname, requestedUrl: target.href, finalUrl: null, httpStatus: null, issues: [], warnings: [] };
        if (item.expectedOrigin && item.expectedOrigin !== base.origin) {
          entry.issues.push("Crawled page belongs to " + item.expectedOrigin + ", but configured target is " + base.origin + ".");
          result.checks.push(entry);
          fail("STALE_CRAWL_ORIGIN", "A generated scenario was crawled from a different website. Recrawl the configured target and regenerate its scenarios.");
          continue;
        }
        result.checks.push(entry);
        let response;
        try {
          response = await page.goto(target.href, { waitUntil: "commit", timeout: 30000 });
          await page.locator("body").waitFor({ state: "attached", timeout: 15000 });
        } catch {
          entry.finalUrl = page.url() || null;
          entry.issues.push("Target could not be reached.");
          fail("TARGET_UNREACHABLE", process.env.TESTPILOT_RUNNER === "self-hosted"
            ? "The selected self-hosted runner could not reach the target. Confirm its machine is online, uses the network where local Playwright can open this URL, and has no firewall or proxy blocking it."
            : "The GitHub-hosted runner could not reach the target. Check the URL or choose a self-hosted runner on a network that can access it.");
          continue;
        }
        const final = new URL(page.url());
        entry.finalUrl = final.href;
        entry.httpStatus = response?.status() ?? null;
        const title = await page.title().catch(() => "");
        const domReady = await page.waitForLoadState("domcontentloaded", { timeout: 8000 })
          .then(() => true, () => false);
        if (!domReady) entry.warnings.push("The server responded, but the document did not finish parsing promptly.");
        if (challenge(final, title)) {
          entry.issues.push("Verification page detected.");
          const googleBlock = /(^|\.)google\./i.test(final.hostname) && final.pathname.startsWith("/sorry");
          fail("TARGET_VERIFICATION", googleBlock
            ? process.env.TESTPILOT_RUNNER === "self-hosted"
              ? "Google still returned a /sorry verification page from the selected self-hosted runner. Confirm this machine uses the same network where local Playwright succeeds. If it does, the site is blocking automated browser access from that network; use an approved staging target or ask the site owner for an accessible test endpoint."
              : "Google returned a /sorry verification page to the GitHub-hosted runner. This is not a sign-in screen. Choose a self-hosted runner on a network that can access the site, or use an approved staging target."
            : "Target access is blocked by a verification page. Configure an accessible staging URL and retry.");
          continue;
        }
        if (!response || response.status() >= 400) {
          entry.issues.push("HTTP " + (response ? response.status() : "unknown"));
          fail("TARGET_HTTP_ERROR", "The target returned an HTTP error. Check the staging URL and service health.");
          continue;
        }
        if (final.origin !== target.origin || final.pathname !== target.pathname) {
          entry.issues.push("Unexpected redirect to " + final.origin + final.pathname);
          fail("TARGET_REDIRECT", "The target redirected to another page. Update the target URL or review the redirect.");
          continue;
        }
        if (!item.locators.length) entry.warnings.push("No literal page locators were available for preflight. The test will verify its own actions.");
        const missingLocators = [];
        for (const check of item.locators) {
          const record = message => (check.afterInteraction ? entry.warnings : entry.issues).push(message);
          try {
            const allowed = ["locator", "getByRole", "getByLabel", "getByPlaceholder", "getByTestId", "getByText", "getByTitle", "getByAltText"];
            if (!allowed.includes(check.method)) throw new Error("Unsupported locator");
            let locator = check.options ? page[check.method](check.value, check.options) : page[check.method](check.value);
            for (const part of check.chain || []) {
              if (part.method === "first" || part.method === "last") locator = locator[part.method]();
              else if (part.method === "nth") locator = locator.nth(part.value);
              else if (part.method === "filter") locator = locator.filter({ hasText: part.value });
              else throw new Error("Unsupported locator chain");
            }
            const count = await locator.count();
            if (count !== 1) {
              if (count === 0 && !check.afterInteraction) missingLocators.push({ check, locator });
              else record(check.method + " " + check.value + ": matched " + count + " elements.");
            } else if (["fill", "type", "clear"].includes(check.action) && !(await locator.isEditable())) {
              record(check.method + " " + check.value + ": element is not editable.");
            } else if (check.action === "selectOption" && !(await locator.evaluate(el => el.tagName === "SELECT"))) {
              record(check.method + " " + check.value + ": element is not a select.");
            } else if (["check", "uncheck"].includes(check.action) && !(await locator.evaluate(el => el.matches('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]')))) {
              record(check.method + " " + check.value + ": element is not a checkbox or radio.");
            }
          } catch {
            record(check.method + " " + check.value + ": could not validate.");
          }
        }
        let pageIncomplete = false;
        if (missingLocators.length) {
          // Give scripts and streamed HTML a brief window to expose initial controls.
          await page.waitForTimeout(2000);
          const stillMissing = [];
          for (const { check, locator } of missingLocators) {
            const count = await locator.count();
            if (count !== 1) {
              const message = check.method + " " + check.value + ": matched " + count + " elements.";
              (check.afterInteraction ? entry.warnings : entry.issues).push(message);
              stillMissing.push(check);
            }
          }
          if (stillMissing.length && !domReady) {
            entry.issues.push("The page response arrived, but the document remained incomplete and expected controls never appeared.");
            pageIncomplete = true;
          }
        }
        if (entry.issues.length) {
          if (pageIncomplete) fail("TARGET_INCOMPLETE", "The target returned a page but did not finish loading its content. Check the site response or try again when it is stable.");
          else fail("LOCATOR_VALIDATION", "Some generated locators did not uniquely match the intended page. Review and repair them before retrying.");
        }
      }
    } finally { await browser.close(); }
  }
}
main().catch(error => {
    const message = String(error && error.message || "");
    if (process.env.TESTPILOT_PREFLIGHT_DEBUG === "1") console.error(error);
    if (/Invalid URL|HTTP or HTTPS|origin/i.test(message)) fail("TARGET_CONFIG", "The configured target URL or route is invalid. Update TESTPILOT_BASE_URL and recrawl the target.");
    else fail("PREFLIGHT_ERROR", "Browser preflight could not complete. Check the workflow log and browser installation.");
  })
  .finally(() => {
    fs.mkdirSync("test-results", { recursive: true });
    fs.writeFileSync("test-results/testpilot-preflight.json", JSON.stringify(result, null, 2));
    console.log(result.code + ": " + result.message);
    if (result.status !== "passed") process.exitCode = 1;
  });
`;
