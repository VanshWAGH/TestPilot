import { describe, expect, it } from "vitest";
import { describeCrawlFailure } from "../components/crawler/crawl-failure";

describe("describeCrawlFailure", () => {
  it.each(["CRAWL_BROWSER_UNAVAILABLE", "browserType.launch: Executable doesn't exist at /root/.cache/ms-playwright/chrome"])("handles browser errors from new and old jobs", (error) => {
    expect(describeCrawlFailure(error).title).toBe("Browser unavailable");
  });
  it("explains verification and target failures", () => {
    expect(describeCrawlFailure("The target redirected to a Google verification page.").title).toBe("Target requires verification");
    expect(describeCrawlFailure("The target returned HTTP 403.").title).toBe("Target unavailable");
  });
  it("provides a fallback for other failures", () => {
    expect(describeCrawlFailure("Navigation timed out").title).toBe("Crawl could not finish");
  });
});
