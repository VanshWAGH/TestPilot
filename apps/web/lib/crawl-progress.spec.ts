import { describe, expect, it } from "vitest";
import { crawlJobProgress, parseCrawlJob } from "../components/crawler/crawl-progress";

const job = { id: "job-1", projectId: "project-1", status: "in_progress", pagesCrawled: 3, pagesFound: 8 };

describe("persisted crawl progress", () => {
  it("maps the stored page counts and estimates progress against the page limit", () => {
    const parsed = parseCrawlJob(job)!;
    expect(crawlJobProgress(parsed, 10)).toMatchObject({
      pagesCrawled: 3, pagesDiscovered: 8, percentComplete: 30, status: "in_progress",
    });
  });

  it("marks completed jobs as fully complete even below the limit", () => {
    const parsed = parseCrawlJob({ ...job, status: "completed" })!;
    expect(crawlJobProgress(parsed, 30).percentComplete).toBe(100);
  });

  it("preserves newer live counts and route details when polling lags", () => {
    const parsed = parseCrawlJob(job)!;
    const previous = { ...crawlJobProgress(parsed, 10), pagesCrawled: 5, pagesDiscovered: 12, currentUrl: "https://example.com/" };
    expect(crawlJobProgress(parsed, 10, previous)).toMatchObject({
      pagesCrawled: 5, pagesDiscovered: 12, percentComplete: 50, currentUrl: "https://example.com/",
    });
  });

  it("does not reuse another job's counts", () => {
    const parsed = parseCrawlJob(job)!;
    const previous = { ...crawlJobProgress(parsed, 10), jobId: "old", pagesCrawled: 9 };
    expect(crawlJobProgress(parsed, 10, previous).pagesCrawled).toBe(3);
  });

  it("rejects incomplete responses and supports alternate discovered counts", () => {
    expect(parseCrawlJob(null)).toBeNull();
    expect(parseCrawlJob({ ...job, status: "unknown" })).toBeNull();
    expect(parseCrawlJob({ ...job, pagesFound: undefined, pagesDiscovered: 7 })?.pagesFound).toBe(7);
  });
});
