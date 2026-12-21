import { describe, expect, it } from "vitest";
import { localScreenshotKey, screenshotDisplayUrl } from "./screenshot-location";

describe("screenshot locations", () => {
  const project = "abc-123";
  const key = "projects/abc-123/crawls/job-456/1.png";
  it("converts stored local file URLs to browser-readable URLs", () => {
    const file = "file:///app/.storage/testpilot-artifacts/" + key;
    expect(localScreenshotKey(file, project)).toBe(key);
    expect(screenshotDisplayUrl(file, project, "page-1")).toBe("/api/crawler/projects/abc-123/pages/page-1/screenshot");
  });
  it("keeps hosted URLs and rejects unrelated local paths", () => {
    expect(screenshotDisplayUrl("https://example.com/shot.png", project, "page")).toBe("https://example.com/shot.png");
    expect(localScreenshotKey("file:///app/.storage/projects/other/crawls/job/1.png", project)).toBeNull();
    expect(screenshotDisplayUrl("file:///tmp/missing.png", project, "page")).toBeNull();
  });
});
