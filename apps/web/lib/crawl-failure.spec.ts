import { describe, expect, it } from "vitest";
import { describeCrawlFailure } from "../components/crawler/crawl-failure";

describe("describeCrawlFailure", () => {
  it.each(["CRAWL_BROWSER_UNAVAILABLE", "browserType.launch: Executable doesn't exist at /root/.cache/ms-playwright/chrome"])("handles browser errors from new and old jobs", (error) => {
    expect(describeCrawlFailure(error).title).toBe("Browser unavailable");
  });
  it("provides a fallback for other failures", () => {
    expect(describeCrawlFailure("Navigation timed out").title).toBe("Crawl could not finish");
  });
});
