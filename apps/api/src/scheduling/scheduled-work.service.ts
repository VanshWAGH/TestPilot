import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RunnerService } from "../runs/runner.service";
import { FlakyDetectionService } from "../runs/flaky-detection.service";
import { CrawlerService } from "../crawler/crawler.service";
import { BaselineService } from "../baselines/baseline.service";

@Injectable()
export class ScheduledWorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: RunnerService,
    private readonly crawler: CrawlerService,
    private readonly baselines: BaselineService,
    private readonly flakyTests: FlakyDetectionService,
  ) {}

  async nightlyRegression(projectId: string, environmentId?: string) {
    const run = await this.runner.triggerRun(projectId, { environmentId, triggerType: "schedule" });
    return { status: "triggered", jobType: "nightly_regression", projectId, environmentId, run };
  }

  async dailyCrawl(projectId: string) {
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { crawlDepth: true, maxPages: true } });
    const crawl = await this.crawler.startCrawl(projectId, {
      maxDepth: project.crawlDepth, maxPages: project.maxPages, incremental: true, runAsync: true,
    });
    return { status: "triggered", jobType: "daily_crawl_refresh", projectId, crawlJobId: crawl.id };
  }

  async weeklyBaselines(projectId: string) {
    const pages = await this.prisma.page.findMany({
      where: { projectId, snapshots: { some: {} } },
      select: { id: true, snapshots: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } } },
    });
    let refreshed = 0;
    for (const page of pages) {
      await this.baselines.createOrPromoteBaseline(projectId, { pageId: page.id, snapshotId: page.snapshots[0].id });
      refreshed++;
    }
    return { status: "triggered", jobType: "weekly_baseline_refresh", projectId, refreshed };
  }

  async nightlyFlakiness(projectId: string) {
    const tests = await this.flakyTests.detectFlakyTests(projectId);
    return { status: "triggered", jobType: "nightly_flakiness_analysis", projectId, flakyTests: tests.length };
  }
}
