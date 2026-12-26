import { Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma } from "@testpilot/db";
import { StorageService } from "../storage/storage.service";
import { EncryptionService } from "../common/crypto/encryption.service";
import { TriggerCrawlDto } from "./dto/trigger-crawl.dto";
import { RobotsParser } from "./utils/robots-parser";
import { SitemapParser } from "./utils/sitemap-parser";
import { DomExtractor, ExtractedPageData } from "./utils/dom-extractor";
import { crawlFailureMessage } from "./crawl-failure";
import { isAllowedCrawlUrl, crawlRedirectMessage } from "./crawl-navigation";
import { localScreenshotKey, screenshotDisplayUrl } from "./screenshot-location";
import { chromium, Browser, BrowserContext, Page as PlaywrightPage } from "playwright";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { QUEUES } from "../queue/queue.constants";
import { CrawlerGateway } from "./crawler.gateway";

export interface CrawlProgressEvent {
  jobId: string;
  projectId: string;
  status: "pending" | "in_progress" | "completed" | "failed";
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesSkipped: number;
  currentUrl?: string;
  currentStage?: string;
  extractionStatus?: string;
  thumbnailUrl?: string | null;
  pageTitle?: string;
  elementsCount?: number;
  message?: string;
  error?: string;
}

export interface RouteGraphNode {
  id: string;
  label: string;
  path: string;
  elementsCount: number;
}

export interface RouteGraphEdge {
  source: string;
  target: string;
  action?: string;
}

export interface RouteGraph {
  nodes: RouteGraphNode[];
  edges: RouteGraphEdge[];
}

@Injectable()
export class CrawlerService {
  private readonly logger = new Logger(CrawlerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly encryption: EncryptionService,
    @Optional()
    @InjectQueue(QUEUES.CRAWL)
    private readonly crawlQueue?: Queue,
    @Optional()
    private readonly crawlerGateway?: CrawlerGateway,
  ) {}

  /**
   * Broadcasts a progress event via WebSocket and optional callback.
   */
  private emitProgress(
    event: CrawlProgressEvent,
    maxPages: number,
    onProgress?: (progress: CrawlProgressEvent) => void,
  ) {
    const percentComplete = maxPages > 0
      ? Math.min(100, Math.round((event.pagesCrawled / maxPages) * 100))
      : 0;

    if (this.crawlerGateway?.server) {
      this.crawlerGateway.broadcastCrawlProgress({
        jobId: event.jobId,
        projectId: event.projectId,
        status: event.status,
        pagesCrawled: event.pagesCrawled,
        pagesDiscovered: event.pagesDiscovered,
        pagesSkipped: event.pagesSkipped,
        currentUrl: event.currentUrl,
        currentStage: event.currentStage,
        extractionStatus: event.extractionStatus,
        thumbnailUrl: event.thumbnailUrl,
        pageTitle: event.pageTitle,
        elementsCount: event.elementsCount,
        message: event.message,
        percentComplete,
        timestamp: new Date().toISOString(),
      });
    }

    if (onProgress) {
      onProgress(event);
    }
  }

  /**
   * Triggers a crawl job. If async is requested and queue is available, adds to BullMQ; otherwise runs immediately.
   */
  async startCrawl(projectId: string, dto: TriggerCrawlDto) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        environments: {
          include: { credentials: true },
        },
      },
    });

    if (!project) {
      throw new NotFoundException(`Project with ID "${projectId}" not found`);
    }

    // Determine target environment
    let environment = dto.environmentId
      ? project.environments.find((e) => e.id === dto.environmentId)
      : project.environments.find((e) => e.isDefault) || project.environments[0];

    // Create database CrawlJob entry
    const crawlJob = await this.prisma.crawlJob.create({
      data: {
        projectId,
        environmentId: environment ? environment.id : null,
        status: "pending",
        depth: dto.maxDepth ?? 2,
        pagesFound: 0,
        pagesCrawled: 0,
      },
    });

    this.logger.log(
      `Created crawl job ${crawlJob.id} for project "${project.name}" (depth: ${crawlJob.depth})`,
    );

    // If async is requested and BullMQ queue is injected
    if (dto.runAsync && this.crawlQueue) {
      await this.crawlQueue.add("crawl", {
        crawlJobId: crawlJob.id,
        projectId,
        options: dto,
      });
      this.logger.log(`Enqueued crawl job ${crawlJob.id} into BullMQ "${QUEUES.CRAWL}" queue`);
    } else {
      // Fire-and-forget background promise so API returns immediately while crawler runs
      this.executeCrawl(crawlJob.id, dto).catch((err) => {
        this.logger.error(`Error in crawl job ${crawlJob.id}: ${err.message}`, err.stack);
      });
    }

    return crawlJob;
  }

  /**
   * Retrieves crawl job with progress details.
   */
  async getCrawlJob(jobId: string) {
    const job = await this.prisma.crawlJob.findUnique({
      where: { id: jobId },
      include: {
        pages: {
          select: {
            id: true,
            url: true,
            route: true,
            title: true,
            lastCrawledAt: true,
            _count: { select: { elements: true } },
          },
        },
      },
    });

    if (!job) {
      throw new NotFoundException(`Crawl job with ID "${jobId}" not found`);
    }

    return job;
  }

  /**
   * Retrieves latest crawl job for a project.
   */
  async getLatestCrawlJob(projectId: string) {
    return await this.prisma.crawlJob.findFirst({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      include: {
        pages: {
          take: 10,
          select: {
            id: true,
            url: true,
            route: true,
            title: true,
            _count: { select: { elements: true } },
          },
        },
      },
    });
  }

  /**
   * Retrieves all discovered pages for a project with element counts and snapshot thumbnails.
   */
  async getProjectPages(projectId: string) {
    const pages = await this.prisma.page.findMany({
      where: { projectId },
      include: {
        _count: { select: { elements: true } },
        snapshots: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { screenshotUrl: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return pages.map((p) => ({
      id: p.id,
      projectId: p.projectId,
      url: p.url,
      route: p.route,
      title: p.title,
      elementsCount: p._count.elements,
      screenshotThumbnailUrl: screenshotDisplayUrl(p.snapshots[0]?.screenshotUrl, projectId, p.id),
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.lastCrawledAt?.toISOString() || p.createdAt.toISOString(),
    }));
  }

  async getPageScreenshot(projectId: string, pageId: string): Promise<Buffer> {
    const page = await this.prisma.page.findFirst({
      where: { id: pageId, projectId },
      select: { snapshots: { orderBy: { createdAt: "desc" }, take: 1, select: { screenshotUrl: true } } },
    });
    const key = localScreenshotKey(page?.snapshots[0]?.screenshotUrl, projectId);
    if (!key) throw new NotFoundException("Screenshot unavailable");
    try {
      return await this.storage.download(key);
    } catch {
      throw new NotFoundException("Screenshot unavailable");
    }
  }

  /**
   * Retrieves detailed inspection view of a page, including elements, locators, and latest snapshot.
   */
  async getPageDetails(projectId: string, pageId: string) {
    const page = await this.prisma.page.findFirst({
      where: { id: pageId, projectId },
      include: {
        elements: true,
        snapshots: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (!page) {
      throw new NotFoundException(`Page ${pageId} not found in project ${projectId}`);
    }

    const latest = page.snapshots[0] || null;

    return {
      id: page.id,
      projectId: page.projectId,
      url: page.url,
      route: page.route,
      title: page.title,
      domFingerprint: page.domFingerprint,
      accessibilityFingerprint: page.accessibilityFingerprint,
      contentHash: page.contentHash,
      elementsCount: page.elements.length,
      elements: page.elements.map((el) => ({
        elementId: el.id,
        tag: el.elementTag,
        role: el.elementRole || undefined,
        accessibleName: el.accessibleName || undefined,
        testId: el.testId || undefined,
        textContent: el.textContent || undefined,
        primaryLocator: el.primaryLocator,
        fallbackLocators: (el.fallbackLocators as string[]) || [],
        domFingerprint: el.domFingerprint,
        domPath: el.domPath,
        boundingBox: (el.boundingBox as any) || undefined,
      })),
      latestSnapshot: latest
        ? {
            id: latest.id,
            pageId: latest.pageId,
            domHash: page.domFingerprint || "",
            a11yTreeJson: latest.accessibilityTreeJson,
            screenshotUrl: screenshotDisplayUrl(latest.screenshotUrl, projectId, page.id) || undefined,
            consoleLogs: latest.consoleLogs,
            createdAt: latest.createdAt.toISOString(),
          }
        : null,
      createdAt: page.createdAt.toISOString(),
      updatedAt: page.lastCrawledAt?.toISOString() || page.createdAt.toISOString(),
    };
  }

  /**
   * Retrieves directed route navigation graph (nodes & edges) for a project.
   */
  async getProjectRouteGraph(projectId: string): Promise<RouteGraph> {
    const latestSnapshot = await this.prisma.pageSnapshot.findFirst({
      where: {
        page: { projectId },
        routeGraph: { not: null as any },
      },
      orderBy: { createdAt: "desc" },
      select: { routeGraph: true },
    });

    if (
      latestSnapshot?.routeGraph &&
      typeof latestSnapshot.routeGraph === "object" &&
      "nodes" in latestSnapshot.routeGraph
    ) {
      return latestSnapshot.routeGraph as unknown as RouteGraph;
    }

    // Fallback: build nodes from current pages
    const pages = await this.prisma.page.findMany({
      where: { projectId },
      include: { _count: { select: { elements: true } } },
      orderBy: { createdAt: "asc" },
    });

    return {
      nodes: pages.map((p) => ({
        id: p.id,
        label: p.title || p.route,
        path: p.route,
        elementsCount: p._count.elements,
      })),
      edges: [],
    };
  }

  /**
   * Core execution engine for crawling target web applications.
   * Supports incremental re-crawl: skips pages whose fingerprint hasn't changed.
   */
  async executeCrawl(
    crawlJobId: string,
    options: Partial<TriggerCrawlDto> = {},
    onProgress?: (progress: CrawlProgressEvent) => void,
  ) {
    const crawlJob = await this.prisma.crawlJob.findUnique({
      where: { id: crawlJobId },
      include: {
        project: true,
        environment: {
          include: { credentials: true },
        },
      },
    });

    if (!crawlJob) {
      throw new NotFoundException(`Crawl job ${crawlJobId} not found`);
    }

    // Mark job in_progress
    await this.prisma.crawlJob.update({
      where: { id: crawlJobId },
      data: {
        status: "in_progress",
        startedAt: new Date(),
        errorLog: null,
      },
    });

    const projectId = crawlJob.projectId;
    const maxDepth = options.maxDepth ?? crawlJob.depth ?? 2;
    const maxPages = options.maxPages ?? 30;
    const respectRobotsTxt = options.respectRobotsTxt ?? true;
    const incremental = options.incremental ?? true;
    let rateLimitDelayMs = options.rateLimitDelayMs ?? 300;

    // Build a fingerprint map for incremental re-crawl:
    // Maps normalizedUrl -> { domFingerprint, contentHash }
    let previousFingerprintMap = new Map<string, { domFingerprint: string | null; contentHash: string | null }>();
    if (incremental) {
      const existingPages = await this.prisma.page.findMany({
        where: { projectId },
        select: { url: true, domFingerprint: true, contentHash: true },
      });
      for (const p of existingPages) {
        previousFingerprintMap.set(this.normalizeUrl(p.url), {
          domFingerprint: p.domFingerprint,
          contentHash: p.contentHash,
        });
      }
      this.logger.log(
        `Incremental re-crawl: loaded ${previousFingerprintMap.size} existing page fingerprints`,
      );
    }

    // Resolve entrypoint URL
    const entryUrl =
      crawlJob.environment?.baseUrl || crawlJob.project.baseUrl;
    const targetOrigin = new URL(entryUrl).origin;
    const targetHost = new URL(entryUrl).host;

    this.logger.log(`Starting crawl for project ${projectId} at entrypoint: ${entryUrl}`);

    // Decrypt credentials if present
    let decryptedCreds: { username?: string; password?: string } = {};
    let loginUrl: string | null = null;
    if (crawlJob.environment?.credentials) {
      const creds = crawlJob.environment.credentials;
      loginUrl = creds.loginUrl;
      decryptedCreds = this.encryption.decryptCredentials({
        usernameEncrypted: creds.usernameEncrypted,
        passwordEncrypted: creds.passwordEncrypted,
        encryptionIv: creds.encryptionIv,
      });
    }

    // 1. Fetch and parse robots.txt
    let robotsParser: RobotsParser | null = null;
    if (respectRobotsTxt) {
      try {
        const robotsRes = await fetch(`${targetOrigin}/robots.txt`, {
          signal: AbortSignal.timeout(5000),
        });
        if (robotsRes.ok) {
          const robotsTxt = await robotsRes.text();
          robotsParser = new RobotsParser(robotsTxt, "TestPilotBot");
          const customDelay = robotsParser.getCrawlDelayMs();
          if (customDelay && customDelay > rateLimitDelayMs) {
            rateLimitDelayMs = customDelay;
            this.logger.log(`Honoring robots.txt Crawl-delay: ${rateLimitDelayMs}ms`);
          }
          this.logger.log(`Successfully parsed robots.txt for ${targetOrigin}`);
        }
      } catch (err) {
        this.logger.debug(`No robots.txt found for ${targetOrigin} or fetch failed`);
      }
    }

    // 2. Fetch and parse sitemap.xml
    const sitemapDiscoveredUrls: string[] = [];
    try {
      const sitemapUrlsToCheck = [
        `${targetOrigin}/sitemap.xml`,
        ...(robotsParser ? robotsParser.getSitemaps() : []),
      ];

      for (const sitemapUrl of sitemapUrlsToCheck) {
        const sitemapRes = await fetch(sitemapUrl, {
          signal: AbortSignal.timeout(5000),
        });
        if (sitemapRes.ok) {
          const xml = await sitemapRes.text();
          const urls = SitemapParser.parse(xml, targetHost);
          sitemapDiscoveredUrls.push(...urls);
          this.logger.log(`Discovered ${urls.length} URLs from sitemap ${sitemapUrl}`);
        }
      }
    } catch {
      // Non-fatal if sitemap is missing
    }

    let browser: Browser | null = null;
    let context: BrowserContext | null = null;

    try {
      // Launch Playwright Chromium
      browser = await chromium.launch({
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
        ],
      });

      context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: "TestPilot-Autonomous-QA-Crawler/1.0 (+https://testpilot.io)",
      });

      const page = await context.newPage();

      // Listen for browser console logs and uncaught errors
      const consoleLogsBuffer: Array<{ type: string; text: string; time: string }> = [];
      page.on("console", (msg) => {
        consoleLogsBuffer.push({
          type: msg.type(),
          text: msg.text(),
          time: new Date().toISOString(),
        });
      });
      page.on("pageerror", (err) => {
        consoleLogsBuffer.push({
          type: "error",
          text: `[PageError] ${err.message}`,
          time: new Date().toISOString(),
        });
      });

      // 4. Breadth-First Crawl Queue Initialization
      const queue: Array<{ url: string; depth: number; parentUrl?: string }> = [];
      const visitedUrls = new Set<string>();
      const routeGraphNodes: RouteGraphNode[] = [];
      const routeGraphEdges: RouteGraphEdge[] = [];
      const urlToPageId = new Map<string, string>();
      let pagesCrawled = 0;
      let pagesSkipped = 0;
      let navigationFailure: string | null = null;

      // 3. Handle Authentication if credentials exist
      let initialSeedUrl = entryUrl;
      let initialParentUrl: string | undefined = undefined;

      if (decryptedCreds.username && decryptedCreds.password) {
        const authUrl = loginUrl || entryUrl;
        this.logger.log(`Authenticating with credentials at ${authUrl}...`);
        try {
          await page.goto(authUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
          if (!isAllowedCrawlUrl(page.url(), new URL(authUrl).host)) {
            throw new Error(crawlRedirectMessage(page.url()));
          }
          await page.waitForTimeout(600);

          // Extract and record the Login page before submitting credentials
          try {
            const loginExtracted = await DomExtractor.extract(page, authUrl);
            let loginScreenshotUrl: string | null = null;
            try {
              const shot = await page.screenshot({ fullPage: true, type: "png" });
              const res = await this.storage.upload(
                shot,
                `projects/${projectId}/crawls/${crawlJobId}/login.png`,
                { contentType: "image/png" },
              );
              loginScreenshotUrl = res.publicUrl || res.path;
            } catch {}

            const savedLoginPage = await this.prisma.page.upsert({
              where: {
                id: urlToPageId.get(this.normalizeUrl(authUrl)) || "00000000-0000-0000-0000-000000000000",
              },
              update: {
                crawlJobId,
                title: loginExtracted.title || "Login",
                domFingerprint: loginExtracted.domFingerprint,
                accessibilityFingerprint: loginExtracted.accessibilityFingerprint,
                contentHash: loginExtracted.contentHash,
                lastCrawledAt: new Date(),
              },
              create: {
                projectId,
                crawlJobId,
                url: authUrl,
                route: "/",
                title: loginExtracted.title || "Login",
                domFingerprint: loginExtracted.domFingerprint,
                accessibilityFingerprint: loginExtracted.accessibilityFingerprint,
                contentHash: loginExtracted.contentHash,
                lastCrawledAt: new Date(),
              },
            });

            urlToPageId.set(this.normalizeUrl(authUrl), savedLoginPage.id);
            visitedUrls.add(this.normalizeUrl(authUrl));
            routeGraphNodes.push({
              id: savedLoginPage.id,
              label: savedLoginPage.title || savedLoginPage.route,
              path: savedLoginPage.route,
              elementsCount: loginExtracted.elements.length,
            });

            await this.prisma.pageSnapshot.create({
              data: {
                pageId: savedLoginPage.id,
                crawlJobId,
                domJson: {
                  htmlLength: loginExtracted.domHtml.length,
                  elementsExtracted: loginExtracted.elements.length,
                },
                accessibilityTreeJson: (loginExtracted.accessibilityTree as object) || {},
                screenshotUrl: loginScreenshotUrl,
                consoleLogs: { logs: [] },
                routeGraph: Prisma.JsonNull,
              },
            });

            if (loginExtracted.elements.length > 0) {
              await this.prisma.pageElement.createMany({
                data: loginExtracted.elements.slice(0, 80).map((el) => ({
                  pageId: savedLoginPage.id,
                  elementTag: el.tag,
                  elementRole: el.role || null,
                  accessibleName: el.accessibleName || null,
                  testId: el.testId || null,
                  textContent: el.textContent || null,
                  primaryLocator: el.primaryLocator,
                  fallbackLocators: el.fallbackLocators,
                  domFingerprint: el.domFingerprint,
                  domPath: el.domPath,
                  boundingBox: el.boundingBox || {},
                })),
              });
            }
            pagesCrawled++;
            initialParentUrl = authUrl;

            // Broadcast login page crawled
            this.emitProgress({
              jobId: crawlJobId,
              projectId,
              status: "in_progress",
              pagesDiscovered: 1,
              pagesCrawled,
              pagesSkipped,
              currentUrl: authUrl,
              currentStage: "authenticating",
              extractionStatus: "done",
              thumbnailUrl: loginScreenshotUrl,
              pageTitle: loginExtracted.title || "Login",
              elementsCount: loginExtracted.elements.length,
            }, maxPages, onProgress);
          } catch (loginExtractErr) {
            this.logger.warn(`Failed extracting login page: ${(loginExtractErr as Error).message}`);
          }

          // Try filling credentials with intelligent heuristics
          const userFilled = await this.tryFillInput(page, [
            "#user-name", // SauceDemo
            "input[data-test='username']",
            "input[name='user-name']",
            "input[name='username']",
            "input[name='email']",
            "input[type='email']",
            "input[type='text']",
          ], decryptedCreds.username);

          const passFilled = await this.tryFillInput(page, [
            "#password", // SauceDemo
            "input[data-test='password']",
            "input[name='password']",
            "input[type='password']",
          ], decryptedCreds.password);

          if (userFilled && passFilled) {
            // Click submit
            const submitted = await this.tryClick(page, [
              "#login-button", // SauceDemo
              "input[data-test='login-button']",
              "button[type='submit']",
              "input[type='submit']",
              "button:has-text('Sign In')",
              "button:has-text('Log In')",
            ]);

            if (submitted) {
              await page.waitForTimeout(1500);
              const postLoginUrl = page.url();
              this.logger.log(`Authenticated session established! Landed on: ${postLoginUrl}`);
              if (isAllowedCrawlUrl(postLoginUrl, targetHost, options.allowedDomains)) {
                initialSeedUrl = postLoginUrl;
              }
            }
          }
        } catch (authErr) {
          this.logger.warn(`Auth attempt experienced error: ${(authErr as Error).message}`);
        }
      }

      // Seed queue with initial entry URL
      queue.push({ url: initialSeedUrl, depth: 1, parentUrl: initialParentUrl });

      // Also seed sitemap URLs at depth 1 (capped to 15 to not overflow depth limits)
      for (const sUrl of sitemapDiscoveredUrls.slice(0, 15)) {
        if (sUrl !== initialSeedUrl) {
          queue.push({ url: sUrl, depth: 1 });
        }
      }

      while (queue.length > 0 && pagesCrawled < maxPages) {
        const item = queue.shift()!;
        const normalized = this.normalizeUrl(item.url);

        if (visitedUrls.has(normalized)) {
          continue;
        }

        const parsedUrl = new URL(item.url);

        // Security / Scope check: must match target host or allowed domains
        const isAllowedDomain = isAllowedCrawlUrl(item.url, targetHost, options.allowedDomains);

        if (!isAllowedDomain) {
          continue;
        }

        // Respect robots.txt
        if (robotsParser && !robotsParser.isAllowed(parsedUrl.pathname)) {
          this.logger.debug(`Skipping ${item.url} (disallowed by robots.txt)`);
          continue;
        }

        visitedUrls.add(normalized);

        // ─── Incremental fingerprint check ───────────────────────────────────────
        // If this URL was crawled before and we have a previous fingerprint,
        // do a lightweight HEAD request + quick page.goto to just get new fingerprint,
        // then compare. If unchanged, skip full extraction.
        if (incremental && previousFingerprintMap.has(normalized)) {
          const prev = previousFingerprintMap.get(normalized)!;
          this.logger.debug(`Incremental check for ${item.url} (prev fingerprint: ${prev.contentHash?.slice(0, 8)}...)`);

          try {
            await page.goto(item.url, { waitUntil: "domcontentloaded", timeout: 20000 });
            if (!isAllowedCrawlUrl(page.url(), targetHost, options.allowedDomains)) {
              throw new Error(crawlRedirectMessage(page.url()));
            }
            await page.waitForTimeout(300);

            // Get just the content to compute a quick hash
            const htmlSnippet = await page.evaluate(() => {
              return document.body?.innerText?.slice(0, 2000) || document.documentElement?.outerHTML?.slice(0, 4000) || "";
            });

            // Quick SHA-256 of the snippet for comparison
            const encoder = new TextEncoder();
            const data = encoder.encode(htmlSnippet);
            const hashBuffer = await crypto.subtle.digest("SHA-256", data);
            const hashArray = Array.from(new Uint8Array(hashBuffer));
            const quickHash = hashArray.map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 32);

            // Compare with stored contentHash (first 32 chars)
            const prevHashPrefix = (prev.contentHash || "").slice(0, 32);

            if (prevHashPrefix && quickHash === prevHashPrefix) {
              // Page unchanged — skip extraction
              pagesSkipped++;
              this.logger.log(`[SKIP] Unchanged page (${pagesSkipped} skipped): ${item.url}`);

              this.emitProgress({
                jobId: crawlJobId,
                projectId,
                status: "in_progress",
                pagesDiscovered: visitedUrls.size + queue.length,
                pagesCrawled,
                pagesSkipped,
                currentUrl: item.url,
                currentStage: "incremental_check",
                extractionStatus: "skipped",
                message: `Skipped unchanged page`,
              }, maxPages, onProgress);

              // Still update DB progress
              await this.prisma.crawlJob.update({
                where: { id: crawlJobId },
                data: {
                  pagesCrawled,
                  pagesFound: visitedUrls.size + queue.length,
                },
              });

              // Still discover child links (even if we skip re-extraction)
              if (item.depth < maxDepth) {
                const discoveredLinks = await page.evaluate((): string[] => {
                  return Array.from(document.querySelectorAll("a[href]"))
                    .map(a => (a as HTMLAnchorElement).href)
                    .filter(h => h && !h.startsWith("javascript:") && !h.startsWith("mailto:") && !h.startsWith("tel:"));
                });

                for (const link of discoveredLinks) {
                  const normLink = this.normalizeUrl(link);
                  if (!visitedUrls.has(normLink) && !queue.some((q) => this.normalizeUrl(q.url) === normLink)) {
                    try {
                      const pl = new URL(link);
                      if (pl.host.toLowerCase() === targetHost.toLowerCase()) {
                        queue.push({ url: link, depth: item.depth + 1, parentUrl: item.url });
                      }
                    } catch {}
                  }
                }
              }

              continue;
            }

            this.logger.log(`Page changed, re-extracting: ${item.url}`);
          } catch (incErr) {
            this.logger.warn(`Incremental check failed for ${item.url}, proceeding with full crawl: ${(incErr as Error).message}`);
            // Navigate was already attempted; fall through to full crawl below
          }
        }
        // ─────────────────────────────────────────────────────────────────────────

        // Rate limiting polite delay
        if (rateLimitDelayMs > 0 && pagesCrawled > 0) {
          await new Promise((r) => setTimeout(r, rateLimitDelayMs));
        }

        this.logger.log(
          `Crawling [${pagesCrawled + 1}/${maxPages}] (Depth ${item.depth}): ${item.url}`,
        );

        // Notify navigating
        this.emitProgress({
          jobId: crawlJobId,
          projectId,
          status: "in_progress",
          pagesDiscovered: visitedUrls.size + queue.length,
          pagesCrawled,
          pagesSkipped,
          currentUrl: item.url,
          currentStage: "navigating",
          extractionStatus: "in_progress",
        }, maxPages, onProgress);

        // Navigate page
        consoleLogsBuffer.length = 0; // Clear logs for current page
        try {
          const response = await page.goto(item.url, {
            waitUntil: "domcontentloaded",
            timeout: 25000,
          });
          if (response && response.status() >= 400) {
            throw new Error("The target returned HTTP " + response.status() + ". Check its availability and access permissions.");
          }
          // Wait briefly for hydration
          await page.waitForTimeout(600);
        } catch (navErr) {
          this.logger.warn(`Failed to navigate to ${item.url}: ${(navErr as Error).message}`);
          navigationFailure = navErr instanceof Error && navErr.message.startsWith("The target returned HTTP ")
            ? navErr.message : "The target could not be reached. Check its URL and network access.";
          if (normalized === this.normalizeUrl(entryUrl)) throw new Error(navigationFailure);
          pagesSkipped++;
          continue;
        }

        const currentActiveUrl = page.url();
        if (!isAllowedCrawlUrl(currentActiveUrl, targetHost, options.allowedDomains)) {
          const message = crawlRedirectMessage(currentActiveUrl);
          this.logger.warn(message);
          if (normalized === this.normalizeUrl(entryUrl)) throw new Error(message);
          pagesSkipped++;
          this.emitProgress({
            jobId: crawlJobId, projectId, status: "in_progress",
            pagesDiscovered: visitedUrls.size + queue.length, pagesCrawled, pagesSkipped,
            currentUrl: item.url, currentStage: "navigating", extractionStatus: "skipped", message,
          }, maxPages, onProgress);
          continue;
        }

        // Capture screenshot
        let screenshotUrl: string | null = null;
        try {
          const screenshotBuffer = await page.screenshot({
            fullPage: true,
            type: "png",
          });

          const storageKey = `projects/${projectId}/crawls/${crawlJobId}/${pagesCrawled + 1}.png`;
          const uploadRes = await this.storage.upload(
            screenshotBuffer,
            storageKey,
            { contentType: "image/png" },
          );
          screenshotUrl = uploadRes.publicUrl || uploadRes.path;
        } catch (shotErr) {
          this.logger.warn(`Failed to take screenshot for ${item.url}: ${(shotErr as Error).message}`);
        }

        // Extract DOM, accessibility tree, interactive elements, and new links
        const extracted = await DomExtractor.extract(page, currentActiveUrl);

        // Persist Page to database
        const savedPage = await this.prisma.page.upsert({
          where: {
            // Find existing page by projectId and url or create new
            id: urlToPageId.get(this.normalizeUrl(currentActiveUrl)) || "00000000-0000-0000-0000-000000000000",
          },
          update: {
            crawlJobId,
            title: extracted.title,
            domFingerprint: extracted.domFingerprint,
            accessibilityFingerprint: extracted.accessibilityFingerprint,
            contentHash: extracted.contentHash,
            lastCrawledAt: new Date(),
          },
          create: {
            projectId,
            crawlJobId,
            url: currentActiveUrl,
            route: extracted.route,
            title: extracted.title,
            domFingerprint: extracted.domFingerprint,
            accessibilityFingerprint: extracted.accessibilityFingerprint,
            contentHash: extracted.contentHash,
            lastCrawledAt: new Date(),
          },
        });

        urlToPageId.set(this.normalizeUrl(currentActiveUrl), savedPage.id);
        pagesCrawled++;

        // Add node to route graph
        routeGraphNodes.push({
          id: savedPage.id,
          label: savedPage.title || savedPage.route,
          path: savedPage.route,
          elementsCount: extracted.elements.length,
        });

        // Add edge from parent if exists
        if (item.parentUrl) {
          const parentPageId = urlToPageId.get(this.normalizeUrl(item.parentUrl));
          if (parentPageId) {
            routeGraphEdges.push({
              source: parentPageId,
              target: savedPage.id,
              action: "navigate",
            });
          }
        }

        // Persist PageSnapshot with DOM, accessibility tree, logs, screenshot
        await this.prisma.pageSnapshot.create({
          data: {
            pageId: savedPage.id,
            crawlJobId,
            domJson: {
              htmlLength: extracted.domHtml.length,
              elementsExtracted: extracted.elements.length,
            },
            accessibilityTreeJson: (extracted.accessibilityTree as object) || {},
            screenshotUrl,
            consoleLogs: {
              logs: consoleLogsBuffer,
            },
            routeGraph: Prisma.JsonNull, // Will update with complete graph at end
          },
        });

        // Persist PageElements in batch
        if (extracted.elements.length > 0) {
          // Clean existing elements for this page first
          await this.prisma.pageElement.deleteMany({
            where: { pageId: savedPage.id },
          });

          // Insert new elements
          await this.prisma.pageElement.createMany({
            data: extracted.elements.slice(0, 80).map((el) => ({
              pageId: savedPage.id,
              elementTag: el.tag,
              elementRole: el.role || null,
              accessibleName: el.accessibleName || null,
              testId: el.testId || null,
              textContent: el.textContent || null,
              primaryLocator: el.primaryLocator,
              fallbackLocators: el.fallbackLocators,
              domFingerprint: el.domFingerprint,
              domPath: el.domPath,
              boundingBox: el.boundingBox || {},
            })),
          });
        }

        // Broadcast page crawled with thumbnail
        this.emitProgress({
          jobId: crawlJobId,
          projectId,
          status: "in_progress",
          pagesDiscovered: visitedUrls.size + queue.length,
          pagesCrawled,
          pagesSkipped,
          currentUrl: currentActiveUrl,
          currentStage: "extracting",
          extractionStatus: "done",
          thumbnailUrl: screenshotUrl,
          pageTitle: extracted.title,
          elementsCount: extracted.elements.length,
        }, maxPages, onProgress);

        // Link Discovery: enqueue undiscovered child links if depth allows
        if (item.depth < maxDepth) {
          for (const link of extracted.discoveredLinks) {
            const normLink = this.normalizeUrl(link);
            if (!visitedUrls.has(normLink) && !queue.some((q) => this.normalizeUrl(q.url) === normLink)) {
              try {
                const parsedLink = new URL(link);
                if (parsedLink.host.toLowerCase() === targetHost.toLowerCase()) {
                  queue.push({
                    url: link,
                    depth: item.depth + 1,
                    parentUrl: currentActiveUrl,
                  });
                }
              } catch {
                // Ignore invalid URLs
              }
            }
          }
        }

        // Update progress in database
        await this.prisma.crawlJob.update({
          where: { id: crawlJobId },
          data: {
            pagesCrawled,
            pagesFound: visitedUrls.size + queue.length,
          },
        });
      }

      if (pagesCrawled === 0 && pagesSkipped === 0) {
        throw new Error(navigationFailure || "No accessible pages were found. Check the target URL and crawl settings.");
      }

      // Compile final Route Graph
      const completeRouteGraph: RouteGraph = {
        nodes: routeGraphNodes,
        edges: routeGraphEdges,
      };

      // Update snapshots with final route graph
      await this.prisma.pageSnapshot.updateMany({
        where: { crawlJobId },
        data: {
          routeGraph: completeRouteGraph as object,
        },
      });

      // Mark CrawlJob completed
      const completedJob = await this.prisma.crawlJob.update({
        where: { id: crawlJobId },
        data: {
          status: "completed",
          completedAt: new Date(),
          pagesCrawled,
          pagesFound: visitedUrls.size + queue.length,
        },
      });

      this.logger.log(
        `Crawl job ${crawlJobId} completed! Crawled ${pagesCrawled} pages, skipped ${pagesSkipped} unchanged, discovered ${visitedUrls.size + queue.length} routes.`,
      );

      // Broadcast completion
      if (this.crawlerGateway?.server) {
        this.crawlerGateway.broadcastCrawlCompleted(crawlJobId, projectId, {
          pagesCrawled,
          pagesSkipped,
          pagesDiscovered: visitedUrls.size + queue.length,
        });
      }
      if (onProgress) {
        onProgress({
          jobId: crawlJobId,
          projectId,
          status: "completed",
          pagesDiscovered: visitedUrls.size + queue.length,
          pagesCrawled,
          pagesSkipped,
        });
      }

      return completedJob;
    } catch (crawlError) {
      const errMsg = (crawlError as Error).message || "Unknown crawl error";
      this.logger.error(`Crawl job ${crawlJobId} failed: ${errMsg}`, (crawlError as Error).stack);
      const publicMessage = crawlFailureMessage(crawlError);

      await this.prisma.crawlJob.update({
        where: { id: crawlJobId },
        data: {
          status: "failed",
          completedAt: new Date(),
          errorLog: publicMessage,
        },
      });

      if (this.crawlerGateway?.server) {
        this.crawlerGateway.broadcastCrawlFailed(crawlJobId, projectId, publicMessage);
      }
      if (onProgress) {
        onProgress({
          jobId: crawlJobId,
          projectId,
          status: "failed",
          pagesDiscovered: 0,
          pagesCrawled: 0,
          pagesSkipped: 0,
          error: publicMessage,
        });
      }

      throw crawlError;
    } finally {
      if (context) {
        await context.close().catch(() => {});
      }
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  }

  /**
   * Helper to normalize URLs (strip query hash fragments, normalize trailing slash)
   */
  private normalizeUrl(rawUrl: string): string {
    try {
      const u = new URL(rawUrl);
      u.hash = "";
      let path = u.pathname;
      if (path.length > 1 && path.endsWith("/")) {
        path = path.slice(0, -1);
      }
      return `${u.origin}${path}${u.search}`;
    } catch {
      return rawUrl.trim();
    }
  }

  /**
   * Helper to attempt filling an input matching multiple candidate selectors.
   */
  private async tryFillInput(page: PlaywrightPage, selectors: string[], value: string): Promise<boolean> {
    for (const sel of selectors) {
      try {
        const el = await page.$(sel);
        if (el && (await el.isVisible())) {
          await el.fill(value);
          return true;
        }
      } catch {
        // Continue to next selector
      }
    }
    return false;
  }

  /**
   * Helper to attempt clicking an element matching candidate selectors.
   */
  private async tryClick(page: PlaywrightPage, selectors: string[]): Promise<boolean> {
    for (const sel of selectors) {
      try {
        const el = await page.$(sel);
        if (el && (await el.isVisible())) {
          await el.click();
          return true;
        }
      } catch {
        // Continue to next selector
      }
    }
    return false;
  }
}
