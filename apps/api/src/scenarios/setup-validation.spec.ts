import { describe, expect, it } from "vitest";
import { DryRunValidationService } from "./dry-run-validation.service";
import { validateSetupFiles } from "./setup-validation";

const validator = Object.create(DryRunValidationService.prototype) as DryRunValidationService;
const files = [
  { path: "package.json", content: '{"name":"suite"}' },
  { path: "playwright.config.ts", content: "export default {};" },
  { path: ".github/workflows/regression.yml", content: "name: tests" },
  { path: "tests/example.spec.ts", content: "import { test } from '@playwright/test'; test('works', async () => {});" }
];

describe("setup validation", () => {
  it("checks the exact proposed files and finds tests", () => {
    const result = validateSetupFiles(files, validator);
    expect(result.isValid).toBe(true);
    expect(result.totalTests).toBe(1);
  });
  it("reports missing imports and invalid JSON", () => {
    const result = validateSetupFiles([
      ...files.slice(1, 3),
      { path: "package.json", content: "{" },
      { path: "tests/example.spec.ts", content: "import { test } from '@playwright/test'; import './missing'; test('works', async () => {});" }
    ], validator);
    expect(result.isValid).toBe(false);
    expect(result.diagnostics.map(d => d.code)).toEqual(expect.arrayContaining(["INVALID_JSON", "MISSING_IMPORT"]));
  });
  it("flags stale Playwright locator expressions before publishing", () => {
    const result = validateSetupFiles([
      ...files.slice(0, 3),
      { path: "tests/example.spec.ts", content: `import { test } from '@playwright/test'; test('works', async ({ page }) => {
        await page.locator('page.getByTestId("input")').fill('value');
        await page.getByRole('a', { name: 'Home' }).click();
      });` }
    ], validator);
    expect(result.isValid).toBe(false);
    expect(result.diagnostics.filter(d => d.code === "INVALID_PLAYWRIGHT_LOCATOR")).toHaveLength(2);
  });

  it("rejects duplicate and traversal paths", () => {
    expect(() => validateSetupFiles([...files, files[0]], validator)).toThrow();
    expect(() => validateSetupFiles([{ path: "../outside.ts", content: "" }], validator)).toThrow();
  });
  it("does not mark an empty suite ready", () => {
    expect(validateSetupFiles(files.slice(0, 3), validator).isValid).toBe(false);
  });
});
