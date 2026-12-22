// Optional integration smoke test. Installs dependencies in a new temporary directory.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { spawnSync } = require("node:child_process");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../apps/web/lib/setup-bundle.ts"), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const bundleModule = new Module(__filename, module);
bundleModule.filename = __filename;
bundleModule.paths = module.paths;
bundleModule._compile(compiled, __filename);
const chrome = process.env.TESTPILOT_SMOKE_CHROME;
const config = `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  reporter: [['html', { open: 'never' }], ['json', { outputFile: 'playwright-report/results.json' }]],
  projects: [{ name: 'chromium', use: { browserName: 'chromium'${chrome ? ", launchOptions: { executablePath: " + JSON.stringify(chrome) + " }" : ""} } }]
});
`;
const { files, issues } = bundleModule.exports.buildSetupBundle({
  testFiles: [{ testFilePath: "tests/smoke.spec.ts", testContent:
    "import { test, expect } from '@playwright/test';\ntest('renders a page', async ({ page }) => { await page.setContent('<h1>Ready</h1>'); await expect(page.getByRole('heading')).toHaveText('Ready'); });\n" }],
  config: { content: config }
});
if (issues.length) throw new Error(issues.join("\n"));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "testpilot-setup-"));
for (const file of files) {
  const target = path.join(dir, file.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, file.content);
}
console.log("Temporary suite:", dir);
function run(command, args) {
  const result = spawnSync(command, args, { cwd: dir, stdio: "inherit", shell: process.platform === "win32", timeout: 300000 });
  if (result.error || result.status !== 0) throw new Error(result.error?.message || command + " failed");
}
run("npm", ["install", "--no-audit", "--no-fund"]);
run("npm", ["run", "validate:setup", "--", "--run-browser"]);
const report = JSON.parse(fs.readFileSync(path.join(dir, "playwright-report/results.json"), "utf8"));
if (!report.stats || report.stats.expected < 1) throw new Error("No passing tests in JSON report");
const apiDir = path.join(__dirname, "../apps/api");
const vitest = path.join(path.dirname(require.resolve("vitest/package.json", { paths: [apiDir] })), "vitest.mjs");
const imported = spawnSync(process.execPath, [vitest, "run", "src/runs/result-import.service.spec.ts", "-t", "imports a generated smoke report"], {
  cwd: apiDir, stdio: "inherit",
  env: { ...process.env, TESTPILOT_SMOKE_REPORT: path.join(dir, "playwright-report/results.json") }, timeout: 120000
});
if (imported.error || imported.status !== 0) throw new Error(imported.error?.message || "Report import smoke test failed");
console.log("Generated suite passed and produced an importable JSON report.");
