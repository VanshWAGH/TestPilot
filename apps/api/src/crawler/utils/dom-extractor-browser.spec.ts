import { describe, expect, it } from "vitest";
import { chromium } from "playwright";
import { DomExtractor } from "./dom-extractor";

describe.runIf(process.env.TESTPILOT_BROWSER_SMOKE === "1")("DOM extraction in Chromium", () => {
  it("distinguishes HTML IDs from test IDs and emits usable roles", async () => {
    const browser = await chromium.launch({ executablePath: process.env.TESTPILOT_CHROMIUM_PATH });
    try {
      const page = await browser.newPage();
      await page.setContent('<label>Name <input id="name"></label><a href="/home">Home</a><button data-test="save">Save</button>');
      const result = await DomExtractor.extract(page, "https://example.test/");
      const name = result.elements.find(e => e.role === "textbox");
      const link = result.elements.find(e => e.role === "link");
      expect(name?.testId).toBeUndefined();
      expect(name?.primaryLocator).toContain('getByRole("textbox"');
      expect(link?.primaryLocator).toContain('getByRole("link"');
      if (name) expect(await page.getByRole("textbox", { name: "Name" }).count()).toBe(1);
      expect(result.elements.find(e => e.testId === "save")?.domPath).toContain("data-test");
    } finally { await browser.close(); }
  }, 30000);
});
