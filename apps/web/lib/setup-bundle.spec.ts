import { describe, expect, it } from "vitest";
import { buildSetupBundle, compareSetupFile } from "./setup-bundle";
import { createSetupZip } from "./setup-zip";

describe("setup bundle", () => {
  it("includes runnable scaffolding and preserves workflow expressions", () => {
    const result = buildSetupBundle({
      testFiles: [{ testFilePath: "tests/example.spec.ts", testContent: "test('example', () => {});" }],
      config: { content: "export default {};" }
    });
    expect(result.issues).toEqual([]);
    const manifest = JSON.parse(result.files.find(f => f.path === "package.json")!.content);
    expect(manifest.devDependencies["@playwright/test"]).toBeTruthy();
    const workflow = result.files.find(f => f.path === ".github/workflows/regression.yml")!.content;
    expect(workflow).toContain("${{ inputs.run_id }}");
    expect(workflow).toContain("node scripts/run-tests.cjs");
    expect(workflow).toContain("run-name: TestPilot ${{ inputs.run_id }}");
    expect(workflow).toContain("name: test-results-json-${{ inputs.run_id }}");
    expect(workflow).toContain("name: playwright-report-${{ inputs.run_id }}");
    expect(workflow).toContain("path: playwright-report/results.json");
    expect(result.files.find(f => f.path === "scripts/validate-setup.cjs")?.content).toContain("--run-browser");
    expect(result.files.find(f => f.path === "scripts/check-browser.cjs")?.content).toContain('args.push("--project=" + browser)');
    expect(workflow).toContain("node scripts/preflight.cjs");
    expect(workflow).toContain("testpilot-preflight-${{ inputs.run_id }}");
    expect(result.files.find(f => f.path === "scripts/run-tests.cjs")?.content).toContain('"--trace", "retain-on-failure"');
    expect(result.files.find(f => f.path === "scripts/preflight.cjs")?.content).toContain("TARGET_VERIFICATION");
  });
  it("exports the exact suite version and browser checks", () => {
    const result = buildSetupBundle({
      suiteVersion: "abc123", baseUrl: "https://example.com",
      testFiles: [{ testFilePath: "tests/a.spec.ts", testContent: "test('a', () => {});",
        browserCheck: { route: "/form", expectedOrigin: "https://example.com", locators: [{ method: "getByLabel", value: "Email" }] } }]
    }, { config: undefined } as any);
    const manifest = JSON.parse(result.files.find(f => f.path === "testpilot-manifest.json")!.content);
    expect(manifest).toMatchObject({ suiteVersion: "abc123", baseUrl: "https://example.com",
      pages: [{ file: "tests/a.spec.ts", route: "/form", expectedOrigin: "https://example.com", locators: [{ method: "getByLabel", value: "Email" }] }] });
  });
  it("flags missing specs and duplicate or invalid paths", () => {
    const result = buildSetupBundle({ testFiles: [
      { testFilePath: "../bad.ts", testContent: "x" },
      { testFilePath: "tests/a.ts", testContent: "a" },
      { testFilePath: "tests/a.ts", testContent: "b" }
    ] });
    expect(result.issues).toHaveLength(3);
    expect(buildSetupBundle({}).issues).toContain("Generate test code for at least one scenario first.");
  });
  it("limits discovery and typechecking to reviewed files", () => {
    const result = buildSetupBundle({
      testFiles: [{ testFilePath: "tests/approved.spec.ts", testContent: "test('approved', () => {});" }],
      config: { content: "export default {\n  testDir: './tests',\n};" }
    });
    const config = result.files.find(f => f.path === "playwright.config.ts")!.content;
    const tsconfig = JSON.parse(result.files.find(f => f.path === "tsconfig.json")!.content);
    expect(config).toContain('testMatch: ["**/tests/approved.spec.ts"]');
    expect(tsconfig.files).toContain("tests/approved.spec.ts");
    expect(tsconfig.include).toEqual([]);
  });

  it("compares existing files without treating line endings as changes", () => {
    const file = { path: "a.ts", content: "one\ntwo" };
    expect(compareSetupFile(file)).toBe("unchecked");
    expect(compareSetupFile(file, new Map())).toBe("new");
    expect(compareSetupFile(file, new Map([["a.ts", "one\r\ntwo"]]))).toBe("unchanged");
    expect(compareSetupFile(file, new Map([["a.ts", "other"]]))).toBe("different");
  });
  it("exports ZIP headers", async () => {
    const bytes = new Uint8Array(await createSetupZip([{ path: "a.txt", content: "hello" }]).arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });
  it("applies target and browser choices and reports missing projects", () => {
    const bundle = {
      testFiles: [{ testFilePath: "tests/a.spec.ts", testContent: "test('a', () => {});" }],
      config: { content: "export default {\n  baseURL: 'https://old.example',\n  projects: [{ name: 'firefox' }]\n};" }
    };
    const result = buildSetupBundle(bundle, { baseUrl: "https://example.com", browser: "firefox" });
    expect(result.issues).toEqual([]);
    expect(result.files.find(f => f.path === "playwright.config.ts")?.content).toContain('"https://example.com"');
    expect(result.files.find(f => f.path === ".github/workflows/regression.yml")?.content).toContain("default: firefox");
    expect(buildSetupBundle(bundle, { browser: "chromium" }).issues[0]).toContain("missing browser project(s): chromium");
    expect(buildSetupBundle(bundle, { browser: "all" }).issues[0]).toContain("missing browser project(s): chromium, webkit");
  });
});
