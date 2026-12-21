export type CrawlStatus = "pending" | "in_progress" | "completed" | "failed";

export interface CrawlProgressEvent {
  jobId: string;
  projectId: string;
  status: string;
  pagesCrawled: number;
  pagesDiscovered: number;
  pagesSkipped?: number;
  currentUrl?: string;
  currentStage?: string;
  extractionStatus?: string;
  thumbnailUrl?: string | null;
  pageTitle?: string;
  elementsCount?: number;
  message?: string;
  percentComplete: number;
  timestamp: string;
}

export interface CrawlJobSnapshot {
  id: string;
  projectId: string;
  status: CrawlStatus;
  pagesCrawled: number;
  pagesFound: number;
  errorLog?: string | null;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

export function parseCrawlJob(value: unknown): CrawlJobSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const job = value as Record<string, unknown>;
  if (typeof job.id !== "string" || typeof job.projectId !== "string" ||
      !["pending", "in_progress", "completed", "failed"].includes(String(job.status))) return null;
  return {
    id: job.id,
    projectId: job.projectId,
    status: job.status as CrawlStatus,
    pagesCrawled: count(job.pagesCrawled) ?? 0,
    pagesFound: count(job.pagesFound) ?? count(job.pagesDiscovered) ?? count(job.routesDiscovered) ?? 0,
    errorLog: typeof job.errorLog === "string" ? job.errorLog : null,
  };
}

export function crawlJobProgress(
  job: CrawlJobSnapshot,
  pageLimit: number,
  previous?: CrawlProgressEvent | null,
): CrawlProgressEvent {
  const prior = previous?.jobId === job.id ? previous : null;
  const limit = Math.max(1, pageLimit || 30);
  const crawled = Math.max(job.pagesCrawled, prior?.pagesCrawled ?? 0);
  return {
    ...prior,
    jobId: job.id,
    projectId: job.projectId,
    status: job.status,
    pagesCrawled: crawled,
    pagesDiscovered: Math.max(job.pagesFound, crawled, prior?.pagesDiscovered ?? 0),
    pagesSkipped: prior?.pagesSkipped ?? 0,
    // This is an estimate against the configured page limit until the job ends.
    percentComplete: job.status === "completed"
      ? 100
      : Math.min(99, Math.round((crawled / limit) * 100)),
    timestamp: new Date().toISOString(),
  };
}
