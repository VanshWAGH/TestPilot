import { preflightScript } from "./preflight-template";

export interface SetupFile { path: string; content: string }
export interface SuiteBundle {
  baseUrl?: string;
  suiteVersion?: string;
  testFiles?: Array<{ testFilePath: string; testContent: string; browserCheck?: { route: string; expectedOrigin?: string; locators: Array<{ method: string; value: string; options?: Record<string, string | boolean> }> } }>;
  pageObjects?: Array<{ filePath?: string; className: string; content: string }>;
  fixtures?: { fixtureFilePath?: string; fixtureContent?: string; authSetupFilePath?: string; authSetupContent?: string };
  config?: { filePath?: string; content?: string };
}

export interface SetupOptions { baseUrl?: string; browser?: "chromium" | "firefox" | "webkit" | "all" }

export function buildSetupBundle(bundle: SuiteBundle, options: SetupOptions = {}): { files: SetupFile[]; issues: string[] } {
  const files: SetupFile[] = [];
  const issues: string[] = [];
  const add = (path: string, content?: string) => {
    if (!content) return;
    const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || normalized.split("/").some(p => p === ".." || !p)) {
      issues.push("A generated file has an invalid path.");
      return;
    }
    if (files.some(f => f.path === normalized)) {
      issues.push("Duplicate file path: " + normalized);
      return;
    }
    files.push({ path: normalized, content });
  };
  for (const f of bundle.testFiles || []) add(f.testFilePath, f.testContent);
  for (const f of bundle.pageObjects || []) add(f.filePath || "pages/" + f.className + ".page.ts", f.content);
  if (bundle.fixtures?.fixtureContent) add(bundle.fixtures.fixtureFilePath || "fixtures/index.ts", bundle.fixtures.fixtureContent);
  if (bundle.fixtures?.authSetupContent) add(bundle.fixtures.authSetupFilePath || "tests/auth.setup.ts", bundle.fixtures.authSetupContent);
  if (bundle.config?.content) {
    const config = options.baseUrl ? bundle.config.content.replace(/^(\s*baseURL:).*$/m, (_, prefix: string) => prefix + " process.env.BASE_URL || " + JSON.stringify(options.baseUrl) + ",") : bundle.config.content;
    // Restrict discovery to this reviewed bundle when the repository contains older specs.
    const specs = (bundle.testFiles || []).map(f => f.testFilePath.replace(/\\/g, "/"))
      .filter(path => /^tests\/[A-Za-z0-9_./-]+\.spec\.ts$/.test(path));
    const match = JSON.stringify(specs.map(path => "**/" + path));
    const marker = /(\btestDir\s*:\s*['"][^'"]+['"]\s*,)/;
    const configured = marker.test(config)
      ? config.replace(marker, (_, value: string) => value + "\n  testMatch: " + match + ",")
      : config.replace(/(export default\s*\{)/, (_, value: string) => value + "\n  testMatch: " + match + ",");
    if (configured === config) issues.push("Could not restrict Playwright discovery to the reviewed specs.");
    add(bundle.config.filePath || "playwright.config.ts", configured);
  }
  if (!bundle.testFiles?.length) issues.push("Generate test code for at least one scenario first.");
  if (!bundle.config?.content) issues.push("Playwright configuration is missing. Refresh the suite bundle.");
  add("package.json", JSON.stringify({
    name: "testpilot-playwright-suite", version: "1.0.0", private: true,
    scripts: { test: "playwright test", "test:list": "playwright test --list", typecheck: "tsc --noEmit", "validate:setup": "node scripts/validate-setup.cjs" },
    devDependencies: { "@playwright/test": "^1.50.0", "@types/node": "^22.0.0", typescript: "^5.6.3" }
  }, null, 2) + "\n");
  const typecheckFiles = files.filter(f => /\.[cm]?tsx?$/.test(f.path)).map(f => f.path);
  add("tsconfig.json", JSON.stringify({
    compilerOptions: { target: "ES2022", module: "CommonJS", moduleResolution: "node", esModuleInterop: true, strict: true, skipLibCheck: true },
    files: typecheckFiles, include: [], exclude: ["node_modules", "playwright-report", "test-results"]
  }, null, 2) + "\n");
  add("scripts/validate-setup.cjs", `const path = require("node:path");
const { spawnSync } = require("node:child_process");

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--run-browser")) {
  console.error("Usage: npm run validate:setup [-- --run-browser]");
  process.exit(1);
}
const tsc = require.resolve("typescript/bin/tsc");
const playwright = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");
const checks = [
  ["TypeScript", [tsc, "--noEmit"]],
  ["Playwright discovery", [playwright, "test", "--list"]],
];
if (args.includes("--run-browser")) checks.push(["Browser tests", [playwright, "test"]]);
else console.log("Browser tests are skipped. Add --run-browser to execute them.");

for (const [name, command] of checks) {
  console.log("\\nChecking " + name);
  const started = Date.now();
  const result = spawnSync(process.execPath, command, {
    stdio: "inherit", env: process.env, timeout: name === "Browser tests" ? 300000 : 120000
  });
  const duration = ((Date.now() - started) / 1000).toFixed(1) + "s";
  if (result.error || result.status !== 0) {
    console.error(name + " failed after " + duration + ". " + (result.error?.message || "Review the output above."));
    process.exit(result.status || 1);
  }
  console.log(name + " passed in " + duration);
}
console.log("\\nRequested checks passed.");
`);
  add("scripts/install-dependencies.cjs", `const { existsSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const command = existsSync("package-lock.json") ? "ci" : "install";
const result = spawnSync(npm, [command], { stdio: "inherit", env: process.env, shell: process.platform === "win32" });
process.exit(result.status ?? 1);
`);
  add("scripts/install-browsers.cjs", `const path = require("node:path");
const { spawnSync } = require("node:child_process");
const cli = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");
const browser = process.env.BROWSER || "chromium";
if (!["chromium", "firefox", "webkit", "all"].includes(browser)) throw new Error("Unsupported browser: " + browser);
const args = [cli, "install"];
if (browser !== "all") args.push(browser);
if (process.env.RUNNER !== "self-hosted") args.push("--with-deps");
const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
process.exit(result.status ?? 1);
`);
  add("scripts/check-browser.cjs", `const path = require("node:path");
const { spawnSync } = require("node:child_process");
const cli = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");
const browser = process.env.BROWSER || "chromium";
if (!["chromium", "firefox", "webkit", "all"].includes(browser)) throw new Error("Unsupported browser: " + browser);
const args = [cli, "test", "--list"];
if (browser !== "all") args.push("--project=" + browser);
const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
if (result.status !== 0) {
  console.error("\\nThe selected browser project '" + browser + "' is not available in playwright.config.ts. Export a suite whose Playwright projects include this browser, then update the test repository workflow.");
  process.exit(result.status || 1);
}
`);
  add("scripts/run-tests.cjs", `const path = require("node:path");
const { spawnSync } = require("node:child_process");
const cli = path.join(path.dirname(require.resolve("@playwright/test/package.json")), "cli.js");
const browser = process.env.BROWSER || "chromium";
const args = [cli, "test", "--workers=1", "--retries=0", "--trace", "retain-on-failure"];
if (browser !== "all") args.push("--project=" + browser);
if (process.env.TEST_TAGS) args.push("--grep", process.env.TEST_TAGS);
const result = spawnSync(process.execPath, args, { stdio: "inherit", env: process.env });
process.exit(result.status ?? 1);
`);
  add("testpilot-manifest.json", JSON.stringify({
    suiteVersion: bundle.suiteVersion || "legacy", baseUrl: options.baseUrl || bundle.baseUrl,
    pages: (bundle.testFiles || []).map(f => ({ file: f.testFilePath, route: f.browserCheck?.route || "/", expectedOrigin: f.browserCheck?.expectedOrigin, locators: f.browserCheck?.locators || [] }))
  }, null, 2) + "\n");
  add("scripts/preflight.cjs", preflightScript);
  add(".gitignore", "node_modules/\nplaywright-report/\ntest-results/\n.env\n");
  add(".github/workflows/regression.yml", `name: TestPilot Playwright Regression
run-name: TestPilot \${{ inputs.run_id }}
on:
  workflow_dispatch:
    inputs:
      run_id:
        required: true
        type: string
      environment:
        default: staging
        type: string
      test_tags:
        default: ""
        type: string
      browser:
        default: chromium
        type: choice
        options: [chromium, firefox, webkit, all]
      runner:
        description: "Use GitHub's hosted runner or a self-hosted runner on your network"
        default: github-hosted
        type: choice
        options: [github-hosted, self-hosted]
jobs:
  playwright-tests:
    runs-on: \${{ inputs.runner == 'self-hosted' && fromJSON('["self-hosted","testpilot-target"]') || 'ubuntu-latest' }}
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install dependencies
        run: node scripts/install-dependencies.cjs
      - name: Install browsers
        env:
          BROWSER: \${{ inputs.browser }}
          RUNNER: \${{ inputs.runner }}
        run: node scripts/install-browsers.cjs
      - name: Verify selected browser project
        env:
          BROWSER: \${{ inputs.browser }}
        run: node scripts/check-browser.cjs
      - name: Validate target and locators in CI
        env:
          BROWSER: \${{ inputs.browser }}
          BASE_URL: \${{ vars.TESTPILOT_BASE_URL }}
          TESTPILOT_RUNNER: \${{ inputs.runner }}
        run: node scripts/preflight.cjs
      - name: Upload preflight report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: testpilot-preflight-\${{ inputs.run_id }}
          path: test-results/testpilot-preflight.json
          if-no-files-found: warn
      - name: Run tests
        env:
          BASE_URL: \${{ vars.TESTPILOT_BASE_URL }}
          BROWSER: \${{ inputs.browser }}
          TEST_TAGS: \${{ inputs.test_tags }}
          TESTPILOT_RUN_ID: \${{ inputs.run_id }}
          TESTPILOT_ENV: \${{ inputs.environment }}
        run: node scripts/run-tests.cjs
      - name: Upload JSON results
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: test-results-json-\${{ inputs.run_id }}
          path: playwright-report/results.json
          if-no-files-found: warn
      - name: Upload reports and traces
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: playwright-report-\${{ inputs.run_id }}
          path: |
            playwright-report/
            test-results/
          if-no-files-found: warn
`);
  if (options.browser && bundle.config?.content) {
    const requiredBrowsers = options.browser === "all" ? ["chromium", "firefox", "webkit"] : [options.browser];
    const missingBrowsers = requiredBrowsers.filter(browser => !new RegExp("name:\\s*['\\x22]" + browser + "['\\x22]").test(bundle.config!.content!));
    if (missingBrowsers.length) issues.push("The Playwright configuration is missing browser project(s): " + missingBrowsers.join(", ") + ". Regenerate the configuration with these browsers enabled.");
  }
  if (options.browser) {
    const workflow = files.find(f => f.path === ".github/workflows/regression.yml");
    if (workflow) workflow.content = workflow.content.replace("default: chromium", "default: " + options.browser);
  }
  add("TESTPILOT-SETUP.md", `# TestPilot suite setup

1. Review the files before copying them into your test repository. Merge existing files manually.
2. Run npm install to create package-lock.json and commit the lockfile.
3. Run npx playwright install for the browsers you need.
4. Run npm run typecheck and npm run test:list.
5. Run npm test when the target application is available.
6. Run npm run validate:setup for TypeScript and Playwright discovery checks.
7. To execute browser tests, install the selected browsers and run npm run validate:setup -- --run-browser.
8. The regression workflow can be run from the repository's Actions page. Use a self-hosted runner when the GitHub-hosted runner cannot reach your target. Register a Linux, macOS, or Windows machine on the same network where local Playwright reaches the target. During setup, add the custom label testpilot-target (for example, append --labels testpilot-target to GitHub's generated config command). For an existing runner, add the label in Settings → Actions → Runners → select the runner → Labels. Keep the runner online and choose self-hosted when dispatching. Preflight checks the target from that machine before tests and reports the runner name, network errors or verification redirects. A self-hosted runner executes workflow code on its machine; use only a trusted repository and workflow.

The generated configuration limits test discovery to the reviewed specs in this bundle. Older repository specs remain on disk. The generated configuration uses BASE_URL to override the target URL. Check project-specific fixtures and environment values before running. The workflow expects the browser project names in playwright.config.ts to match the selected browser. Set the repository Actions variable TESTPILOT_BASE_URL to use an accessible staging URL. CI preflight checks literal locators on each initial page and uploads its report. Dynamic locators and later page states still require test execution. Failed test traces are included in the GitHub Actions report artifact. Runs use one worker and no automatic retries to reduce burst traffic against public demo targets. Self-hosted mode selects only runners with the testpilot-target label.
`);
  return { files, issues };
}

export type FileComparison = "unchecked" | "new" | "unchanged" | "different";
export function compareSetupFile(file: SetupFile, existing?: Map<string, string>): FileComparison {
  if (!existing) return "unchecked";
  if (!existing.has(file.path)) return "new";
  const normalize = (value: string) => value.split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));
  return normalize(existing.get(file.path) || "") === normalize(file.content) ? "unchanged" : "different";
}
