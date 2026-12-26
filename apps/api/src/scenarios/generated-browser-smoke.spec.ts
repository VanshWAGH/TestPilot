import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { TestCodeGeneratorService } from "./test-code-generator.service";
import { PageObjectGeneratorService } from "./page-object-generator.service";

const execute = promisify(execFile);

describe.runIf(process.env.TESTPILOT_BROWSER_SMOKE === "1")("generated browser suite", () => {
  it("runs a generated form test against a local application", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<!doctype html><html><body>
        <label>Email <input id="email"></label>
        <button onclick="document.querySelector('#result').textContent='Welcome ' + document.querySelector('#email').value">Submit</button>
        <div id="result"></div></body></html>`);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not start local server");
    // Keep the temporary suite under the API package so the installed Playwright is resolvable.
    const dir = await mkdtemp(join(process.cwd(), ".testpilot-browser-"));
    try {
      const pageObject = new PageObjectGeneratorService().generatePageObject({
        page: { id: "local", url: "http://127.0.0.1:" + address.port + "/", route: "/", title: "Form" },
        elements: [], crawlContext: { projectName: "Local", baseUrl: "http://127.0.0.1:" + address.port },
      } as any);
      const generator = new TestCodeGeneratorService(null as any, null as any, null as any, null as any, null as any);
      const spec = generator.generateDeterministicSpec({
        title: "Submit form",
        steps: [
          { action: "fill", locator: "page.getByLabel('Email')", value: "test@example.com" },
          { action: "click", locator: "page.getByRole('button', { name: 'Submit' })" },
        ],
        assertions: [{ type: "text", locator: "#result", expected: "Welcome test@example.com" }],
      }, pageObject);
      expect(generator.verifyTypeScript(spec).isValid).toBe(true);
      const files: Record<string, string> = {
        "tests/form.spec.ts": spec.replaceAll("@playwright/test", "playwright/test"),
        [pageObject.filePath]: pageObject.content.replaceAll("@playwright/test", "playwright/test"),
        "tests/old.spec.ts": "throw new Error('Old spec must not run');",
        "playwright.config.ts": `import { defineConfig } from 'playwright/test';
          export default defineConfig({
            testDir: './tests', testMatch: ['**/tests/form.spec.ts'],
            use: { baseURL: 'http://127.0.0.1:${address.port}', launchOptions: {
              executablePath: process.env.TESTPILOT_CHROMIUM_PATH
            } }, projects: [{ name: 'chromium' }]
          });`,
      };
      for (const [name, content] of Object.entries(files)) {
        const path = join(dir, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
      }
      const requireFromApi = createRequire(join(process.cwd(), "package.json"));
      const cli = join(dirname(requireFromApi.resolve("playwright/package.json")), "cli.js");
      const result = await execute(process.execPath, [cli, "test", "--workers=1", "--reporter=line"], {
        cwd: dir, timeout: 60000, env: { ...process.env, CI: "" },
      });
      expect(result.stdout).toContain("1 passed");
      expect(result.stdout).not.toContain("Old spec must not run");
    } finally {
      await rm(dir, { recursive: true, force: true });
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  }, 90000);
});
