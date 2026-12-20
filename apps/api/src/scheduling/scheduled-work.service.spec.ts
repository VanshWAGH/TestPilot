import { describe, expect, it, vi } from "vitest";
import { ScheduledWorkService } from "./scheduled-work.service";

describe("ScheduledWorkService", () => {
  function createWork() {
    const prisma: any = {
      project: { findUniqueOrThrow: vi.fn().mockResolvedValue({ crawlDepth: 4, maxPages: 80 }) },
      page: { findMany: vi.fn().mockResolvedValue([{ id: "page", snapshots: [{ id: "snapshot" }] }]) },
    };
    const runner: any = { triggerRun: vi.fn().mockResolvedValue({ testRunId: "run" }) };
    const crawler: any = { startCrawl: vi.fn().mockResolvedValue({ id: "crawl" }) };
    const baselines: any = { createOrPromoteBaseline: vi.fn().mockResolvedValue({ id: "baseline" }) };
    const flaky: any = { detectFlakyTests: vi.fn().mockResolvedValue([{}]) };
    return { work: new ScheduledWorkService(prisma, runner, crawler, baselines, flaky), runner, crawler, baselines, flaky };
  }

  it("dispatches regression and crawl jobs with the selected settings", async () => {
    const { work, runner, crawler } = createWork();
    await work.nightlyRegression("project", "environment");
    expect(runner.triggerRun).toHaveBeenCalledWith("project", { environmentId: "environment", triggerType: "schedule" });
    expect(await work.dailyCrawl("project")).toMatchObject({ crawlJobId: "crawl" });
    expect(crawler.startCrawl).toHaveBeenCalledWith("project", { maxDepth: 4, maxPages: 80, incremental: true, runAsync: true });
  });

  it("refreshes recorded baselines and reports flaky test counts", async () => {
    const { work, baselines, flaky } = createWork();
    expect(await work.weeklyBaselines("project")).toMatchObject({ refreshed: 1 });
    expect(baselines.createOrPromoteBaseline).toHaveBeenCalledWith("project", { pageId: "page", snapshotId: "snapshot" });
    expect(await work.nightlyFlakiness("project")).toMatchObject({ flakyTests: 1 });
    expect(flaky.detectFlakyTests).toHaveBeenCalledWith("project");
  });
});
