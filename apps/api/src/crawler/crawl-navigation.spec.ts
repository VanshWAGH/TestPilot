import { describe, expect, it } from "vitest";
import { crawlRedirectMessage, isAllowedCrawlUrl, isVerificationUrl } from "./crawl-navigation";

describe("crawl navigation scope", () => {
  it("rejects Google verification pages and omits their query from messages", () => {
    const url = "https://www.google.com/sorry/index?continue=https://example.com&token=secret";
    expect(isVerificationUrl(url)).toBe(true);
    expect(isAllowedCrawlUrl(url, "example.com", ["google.com"])).toBe(false);
    expect(crawlRedirectMessage(url)).toContain("verification");
    expect(crawlRedirectMessage(url)).not.toContain("secret");
  });
  it("allows only the target and explicitly permitted domain boundaries", () => {
    expect(isAllowedCrawlUrl("https://example.com/path", "example.com")).toBe(true);
    expect(isAllowedCrawlUrl("https://sub.allowed.test/path", "example.com", ["allowed.test"])).toBe(true);
    expect(isAllowedCrawlUrl("https://notallowed.test/", "example.com", ["allowed.test"])).toBe(false);
    expect(isAllowedCrawlUrl("file:///etc/passwd", "example.com")).toBe(false);
    expect(isAllowedCrawlUrl("not a URL", "example.com")).toBe(false);
  });
});
