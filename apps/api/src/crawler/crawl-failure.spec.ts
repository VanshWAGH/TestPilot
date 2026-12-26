import { describe, expect, it } from "vitest";
import { crawlFailureMessage } from "./crawl-failure";

describe("crawlFailureMessage", () => {
  it("classifies missing Playwright executables", () => {
    expect(crawlFailureMessage(new Error("browserType.launch: Executable doesn't exist at /root/.cache/ms-playwright/chrome"))).toBe("CRAWL_BROWSER_UNAVAILABLE");
  });
  it("preserves other failures", () => {
    expect(crawlFailureMessage(new Error("Navigation timed out"))).toBe("Navigation timed out");
  });
});
