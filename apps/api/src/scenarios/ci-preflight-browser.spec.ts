import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { preflightScript } from "../../../web/lib/preflight-template";

const execute = promisify(execFile);
describe.runIf(process.env.TESTPILOT_BROWSER_SMOKE === "1")("CI browser preflight", () => {
  it("validates real controls and reports verification and invalid locators", async () => {
    const server = createServer((req, res) => {
      if (req.url === "/blocked") { res.writeHead(302, { location: "/sorry/index" }); res.end(); return; }
      if (req.url === "/partial") {
        res.writeHead(200, { "content-type": "text/html" });
        res.write("<!doctype html><html><head><title>Partial response</title></head><body><header>Demo</header>");
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end('<label>Email <input></label><button>Submit</button><button>Other</button>');
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No local address");
    const dir = await mkdtemp(join(process.cwd(), ".testpilot-preflight-"));
    try {
      await mkdir(join(dir, "scripts"));
      await writeFile(join(dir, "scripts/preflight.cjs"), preflightScript.replace('require("@playwright/test")', 'require("playwright")').replace("].launch()", "].launch({ executablePath: process.env.TESTPILOT_CHROMIUM_PATH })"));
      const manifest: any = { suiteVersion: "test-version", baseUrl: "http://127.0.0.1:" + address.port, pages: [
        { file: "tests/a.spec.ts", route: "/", locators: [{ method: "getByLabel", value: "Email", action: "fill" }] }
      ] };
      const manifestPath = join(dir, "testpilot-manifest.json");
      await writeFile(manifestPath, JSON.stringify(manifest));
      const run = async () => {
        try {
          return await execute(process.execPath, [join(dir, "scripts/preflight.cjs")], {
            cwd: dir, timeout: 60000, env: { ...process.env, BASE_URL: "", BROWSER: "chromium", GITHUB_SHA: "abc123", TESTPILOT_PREFLIGHT_DEBUG: "1" }
          });
        } catch (error: any) {
          if (error.stderr) console.error(error.stderr);
          throw error;
        }
      };
      const report = async () => JSON.parse(await readFile(join(dir, "test-results/testpilot-preflight.json"), "utf8"));
      await run();
      expect(await report()).toMatchObject({
        status: "passed", suiteVersion: "test-version", commitSha: "abc123",
        checks: [expect.objectContaining({
          requestedUrl: "http://127.0.0.1:" + address.port + "/",
          finalUrl: "http://127.0.0.1:" + address.port + "/",
          httpStatus: 200,
        })],
      });
      manifest.pages[0].locators = [{ method: "locator", value: "button", action: "click" }];
      await writeFile(manifestPath, JSON.stringify(manifest));
      await expect(run()).rejects.toThrow();
      expect(await report()).toMatchObject({ status: "failed", code: "LOCATOR_VALIDATION" });
      manifest.pages[0].route = "/blocked";
      await writeFile(manifestPath, JSON.stringify(manifest));
      await expect(run()).rejects.toThrow();
      expect(await report()).toMatchObject({ status: "failed", code: "TARGET_VERIFICATION",
        checks: [expect.objectContaining({ finalUrl: "http://127.0.0.1:" + address.port + "/sorry/index", httpStatus: 200 })] });
      manifest.pages[0].expectedOrigin = "https://stale.example";
      await writeFile(manifestPath, JSON.stringify(manifest));
      await expect(run()).rejects.toThrow();
      expect(await report()).toMatchObject({ status: "failed", code: "STALE_CRAWL_ORIGIN" });
      manifest.pages[0].expectedOrigin = manifest.baseUrl;
      manifest.pages[0].route = "/partial";
      manifest.pages[0].locators = [{ method: "locator", value: "input[name=email]", action: "fill" }];
      await writeFile(manifestPath, JSON.stringify(manifest));
      await expect(run()).rejects.toThrow();
      const incomplete = await report();
      expect(incomplete, JSON.stringify(incomplete)).toMatchObject({ status: "failed", code: "TARGET_INCOMPLETE" });
    } finally {
      await rm(dir, { recursive: true, force: true });
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  }, 90000);
});
