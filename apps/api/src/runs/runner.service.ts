import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { ResultImportService, PlaywrightJsonReport } from "./result-import.service";
import { ArtifactImportService } from "./artifact-import.service";
import { FlakyDetectionService } from "./flaky-detection.service";
import { FailureClassifierService } from "./failure-classifier.service";
import { RunsGateway } from "./runs.gateway";
import { NotificationService } from "./notification.service";
import { TriggerRunDto } from "./dto/trigger-run.dto";
import { ListRunsDto } from "./dto/list-runs.dto";
import { Octokit } from "@octokit/rest";
import AdmZip from "adm-zip";
import type { Prisma } from "@testpilot/db";

// ─── Workflow Dispatch Response ───────────────────────────────────────────────

export interface TriggerRunResult {
  testRunId: string;
  status: string;
  githubWorkflowRunId: string | null;
  workflowDispatchUrl: string;
  message: string;
}

export interface SelfHostedRunnerSummary {
  id: number;
  name: string;
  os: string;
  status: string;
  busy: boolean;
  labels: string[];
  targetReady: boolean;
}

// ─── Polling config ───────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 15_000;   // 15 seconds between polls
const POLL_MAX_ATTEMPTS = 80;       // max 20 minutes (80 × 15s)
const WORKFLOW_FILE = "regression.yml";

@Injectable()
export class RunnerService {
  private readonly logger = new Logger(RunnerService.name);

  // Hook for testing — replace octokit in tests
  public octokitOverride?: Octokit;

  constructor(
    private readonly prisma: PrismaService,
    private readonly resultImportService: ResultImportService,
    private readonly artifactImportService: ArtifactImportService,
    @Optional() private readonly flakyDetectionService?: FlakyDetectionService,
    @Optional() private readonly failureClassifierService?: FailureClassifierService,
    @Optional() private readonly runsGateway?: RunsGateway,
    @Optional() private readonly notificationService?: NotificationService,
  ) {}

  // ─── Instantiate Octokit ──────────────────────────────────────────────────

  private getOctokit(userGitHubToken?: string): Octokit {
    if (this.octokitOverride) return this.octokitOverride;
    const token =
      userGitHubToken?.trim() ||
      process.env.GITHUB_TOKEN?.trim() ||
      process.env.GH_TOKEN?.trim() ||
      process.env.GITHUB_PERSONAL_ACCESS_TOKEN?.trim();

    if (!token) {
      throw new BadRequestException(
        "GitHub is not connected for this session. Reconnect GitHub, then try again.",
      );
    }

    return new Octokit({ auth: token });
  }

  private isInvalidGitHubCredentials(error: any): boolean {
    return error?.status === 401 || /bad credentials|token (is )?(invalid|expired|revoked)/i.test(String(error?.message || ""));
  }

  private invalidGitHubCredentialsMessage(): string {
    return "Your GitHub connection is no longer valid or its access was revoked. Reconnect GitHub, then try again.";
  }

  private async getProjectRepository(projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    if (!project.githubTestRepo) {
      throw new BadRequestException("Connect a test repository in Settings → GitHub before setting up a runner.");
    }
    const parts = project.githubTestRepo.split("/");
    if (parts.length !== 2 || parts.some((part) => !/^[A-Za-z0-9_.-]+$/.test(part))) {
      throw new BadRequestException(`Invalid test repository "${project.githubTestRepo}". Expected owner/repository.`);
    }
    return { owner: parts[0], repo: parts[1], fullName: project.githubTestRepo };
  }

  /** Check the exact runner labels and online state required by the exported workflow. */
  async getSelfHostedRunners(projectId: string, userGitHubToken?: string) {
    const repository = await this.getProjectRepository(projectId);
    try {
      const { data } = await this.getOctokit(userGitHubToken).rest.actions.listSelfHostedRunnersForRepo(repository);
      const runners: SelfHostedRunnerSummary[] = data.runners.map((runner) => {
        const labels = runner.labels.map((label) => label.name);
        return {
          id: runner.id,
          name: runner.name,
          os: runner.os,
          status: runner.status,
          busy: runner.busy,
          labels,
          targetReady: runner.status === "online" && labels.includes("self-hosted") && labels.includes("testpilot-target"),
        };
      });
      const ready = runners.some((runner) => runner.targetReady && !runner.busy);
      return {
        repository: repository.fullName,
        runners,
        online: runners.some((runner) => runner.targetReady),
        ready,
        busy: !ready && runners.some((runner) => runner.targetReady && runner.busy),
        requiredLabels: ["self-hosted", "testpilot-target"],
      };
    } catch (error: any) {
      if (this.isInvalidGitHubCredentials(error)) {
        throw new BadRequestException(this.invalidGitHubCredentialsMessage());
      }
      if (error?.status === 403 || error?.status === 404) {
        throw new BadRequestException("GitHub could not list runners for this repository. Sign in as a repository admin (or ask an admin to set up the runner), then refresh.");
      }
      throw new BadRequestException(`Could not check GitHub runners: ${error?.message || "Unknown GitHub error"}`);
    }
  }

  /** Returns a short-lived runner registration command; the token is never stored by TestPilot. */
  async createSelfHostedRunnerSetup(projectId: string, platform: string, userGitHubToken?: string) {
    if (!["windows-x64", "linux-x64", "macos-x64", "macos-arm64"].includes(platform)) {
      throw new BadRequestException("Choose Windows x64, Linux x64, macOS x64, or macOS Apple silicon.");
    }
    const repository = await this.getProjectRepository(projectId);
    const assetPlatform = ({
      "windows-x64": "win-x64",
      "linux-x64": "linux-x64",
      "macos-x64": "osx-x64",
      "macos-arm64": "osx-arm64",
    } as Record<string, string>)[platform];
    try {
      const { data } = await this.getOctokit(userGitHubToken).rest.actions.createRegistrationTokenForRepo(repository);
      const token = data.token;
      const safeRepoUrl = `https://github.com/${repository.owner}/${repository.repo}`;
      const runnerSuffix = Date.now().toString(36);
      const safeRunnerName = `testpilot-${platform.replace(/[^a-z0-9-]/gi, "-")}-${runnerSuffix}`;
      const command = platform.startsWith("windows-")
        ? [
            "$ErrorActionPreference = 'Stop'",
            "$release = Invoke-RestMethod 'https://api.github.com/repos/actions/runner/releases/latest'",
            "$asset = $release.assets | Where-Object { $_.name -match '^actions-runner-win-x64-.*\\.zip$' } | Select-Object -First 1",
            "if (-not $asset) { throw 'Could not find the latest Windows x64 GitHub Actions runner.' }",
            `$dir = Join-Path $env:USERPROFILE '.testpilot-runner-${runnerSuffix}'`,
            "New-Item -ItemType Directory -Force -Path $dir | Out-Null",
            "$zip = Join-Path $dir 'runner.zip'",
            "Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip",
            "Expand-Archive -Path $zip -DestinationPath $dir -Force",
            "Remove-Item $zip",
            "Set-Location $dir",
            `& .\\config.cmd --unattended --url '${safeRepoUrl}' --token '${token}' --name '${safeRunnerName}' --labels 'testpilot-target' --work '_work'`,
            "if ($LASTEXITCODE -ne 0) { throw 'Runner registration failed. Keep this window open and retry setup in TestPilot.' }",
            "Write-Host 'Runner registered. Keep this PowerShell window open while TestPilot runs tests.' -ForegroundColor Green",
            "& .\\run.cmd",
          ].join("`n")
        : [
            "set -eu",
            `mkdir -p "$HOME/.testpilot-runner-${runnerSuffix}" && cd "$HOME/.testpilot-runner-${runnerSuffix}"`,
            `asset=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);const n=r.assets.find(a=>a.name.match(/^actions-runner-${assetPlatform}-.*\\.tar.gz$/));if(!n)process.exit(2);console.log(n.browser_download_url)})")`,
            "curl -fsSL \"$asset\" | tar xz",
            `./config.sh --unattended --url '${safeRepoUrl}' --token '${token}' --name '${safeRunnerName}' --labels 'testpilot-target' --work '_work'`,
            "./run.sh",
          ].join("\n");
      return { repository: repository.fullName, platform, command, expiresAt: data.expires_at, requiredLabels: ["self-hosted", "testpilot-target"] };
    } catch (error: any) {
      if (this.isInvalidGitHubCredentials(error)) {
        throw new BadRequestException(this.invalidGitHubCredentialsMessage());
      }
      if (error?.status === 403 || error?.status === 404) {
        throw new BadRequestException("GitHub did not allow runner setup. Your signed-in account needs admin access to this test repository. Ask a repository admin to set up the runner.");
      }
      throw new BadRequestException(`Could not prepare runner setup: ${error?.message || "Unknown GitHub error"}`);
    }
  }

  // ─── Task 3.2a — Trigger a test run ──────────────────────────────────────

  /**
   * Creates a TestRun DB record, dispatches the GitHub Actions regression
   * workflow via REST API (workflow_dispatch), and starts background polling.
   */
  async triggerRun(
    projectId: string,
    dto: TriggerRunDto,
    userGitHubToken?: string,
  ): Promise<TriggerRunResult> {
    // 1. Validate project exists and has GitHub connected
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);
    if (!project.githubTestRepo) {
      throw new BadRequestException(
        `Project "${project.name}" is not connected to a GitHub repository. Connect one first.`,
      );
    }

    const repoParts = project.githubTestRepo.split("/");
    if (repoParts.length !== 2) {
      throw new BadRequestException(
        `Invalid GitHub repo format: "${project.githubTestRepo}". Expected "owner/repo".`,
      );
    }
    const [owner, repo] = repoParts;
    // Enforce readiness server-side as well as in the UI, so API callers cannot
    // create runs that GitHub will leave queued indefinitely without a runner.
    if (dto.runner === "self-hosted") {
      const readiness = await this.getSelfHostedRunners(projectId, userGitHubToken);
      if (!readiness.ready) {
        throw new BadRequestException(readiness.busy
          ? "The target-access runner is online but busy. Wait for it to become idle, then dispatch again."
          : "No online target-access runner is registered for this repository. Set up a runner with the testpilot-target label, keep it running, then dispatch again.");
      }
    }
    const ref = dto.branch || project.githubBranch || "main";

    // 2. Resolve environment
    let environment = dto.environmentId
      ? await this.prisma.environment.findFirst({
          where: { id: dto.environmentId, projectId },
        })
      : await this.prisma.environment.findFirst({
          where: { projectId, isDefault: true },
        });

    // 3. Create TestRun record (status: queued)
    const testRun = await this.prisma.testRun.create({
      data: {
        projectId,
        environmentId: environment?.id ?? null,
        triggerType: dto.triggerType ?? "manual",
        status: "queued",
        startedAt: new Date(),
      },
    });

    this.logger.log(
      `Created TestRun ${testRun.id} for project "${project.name}" (env: ${environment?.name ?? "none"})`,
    );

    // 4. Dispatch GitHub Actions workflow
    const octokit = this.getOctokit(userGitHubToken);
    const workflowDispatchUrl = `https://github.com/${owner}/${repo}/actions/workflows/${WORKFLOW_FILE}`;

    const inputs: Record<string, string> = {
      run_id: testRun.id,
      environment: environment?.name ?? dto.environmentId ?? "staging",
      test_tags: dto.testTags ?? "",
      browser: dto.browser ?? "chromium",
    };
    // Older user repositories have not exported the runner input yet. Omit the
    // default so those workflows continue to dispatch on their configured runner.
    if (dto.runner === "self-hosted") inputs.runner = dto.runner;

    let githubWorkflowRunId: string | null = null;

    try {
      await octokit.rest.actions.createWorkflowDispatch({
        owner,
        repo,
        workflow_id: WORKFLOW_FILE,
        ref,
        inputs,
      });

      this.logger.log(
        `Dispatched workflow "${WORKFLOW_FILE}" on ${owner}/${repo}@${ref} for TestRun ${testRun.id}`,
      );

      // 5. Wait briefly then find the triggered workflow run ID
      await new Promise((r) => setTimeout(r, 3000));
      githubWorkflowRunId = await this.findLatestWorkflowRunId(
        octokit, owner, repo, testRun.id,
      );

      // 6. Update TestRun with GitHub run ID and status
      await this.prisma.testRun.update({
        where: { id: testRun.id },
        data: {
          githubWorkflowRunId,
          status: "in_progress",
        },
      });

      // 7. Start background polling (non-blocking)
      this.startPolling(
        testRun.id,
        owner,
        repo,
        githubWorkflowRunId,
        userGitHubToken,
      ).catch((err) =>
        this.logger.error(
          `Polling error for TestRun ${testRun.id}: ${err.message}`,
        ),
      );

      // 8. Broadcast run started via WebSocket
      this.runsGateway?.broadcastRunStarted(projectId, testRun.id, {
        status: "in_progress",
        githubWorkflowRunId,
      });
    } catch (err: any) {
      // If dispatch fails, mark run as cancelled and re-throw
      await this.prisma.testRun.update({
        where: { id: testRun.id },
        data: { status: "cancelled", completedAt: new Date() },
      });
      const message = String(err?.message || "Unknown GitHub Actions error.");
      const staleRunnerInput = err?.status === 422 &&
        /unexpected inputs provided/i.test(message) && /runner/i.test(message);
      throw new BadRequestException(this.isInvalidGitHubCredentials(err)
        ? this.invalidGitHubCredentialsMessage()
        : staleRunnerInput
        ? "Your test repository's regression.yml is outdated and does not declare the runner input. Re-export the setup bundle from TestPilot, update .github/workflows/regression.yml in the test repository, and dispatch again. You can select GitHub-hosted until that workflow is updated."
        : `Failed to dispatch GitHub Actions workflow: ${message}`);
    }

    return {
      testRunId: testRun.id,
      status: "in_progress",
      githubWorkflowRunId,
      workflowDispatchUrl,
      message: `TestRun ${testRun.id} created and workflow dispatched successfully.`,
    };
  }

  // ─── Task 3.2b — Find the GHA run ID after dispatch ──────────────────────

  /**
   * After a workflow_dispatch, GHA creates a new run asynchronously.
   * We poll the list of recent runs and correlate by TESTPILOT_RUN_ID job input
   * or by time (the run dispatched most recently for this workflow).
   */
  private async findLatestWorkflowRunId(
    octokit: Octokit,
    owner: string,
    repo: string,
    testRunId: string,
  ): Promise<string | null> {
    try {
      const { data } = await octokit.rest.actions.listWorkflowRuns({
        owner,
        repo,
        workflow_id: WORKFLOW_FILE,
        per_page: 5,
        event: "workflow_dispatch",
      });

      const run = data.workflow_runs.find(
        (candidate) => candidate.display_title === `TestPilot ${testRunId}`,
      );
      if (run) {
        this.logger.log(`Linked GHA run ${run.id} to TestRun ${testRunId}`);
        return String(run.id);
      }
    } catch (err: any) {
      this.logger.warn(`Could not find GHA run ID: ${err.message}`);
    }
    return null;
  }

  // ─── Task 3.2c — Background polling ──────────────────────────────────────

  /**
   * Polls GitHub Actions every 15 seconds until the workflow run completes
   * (or max attempts exceeded), then updates the TestRun record.
   */
  private async startPolling(
    testRunId: string,
    owner: string,
    repo: string,
    workflowRunId: string | null,
    userGitHubToken?: string,
  ): Promise<void> {
    if (!workflowRunId) {
      const discoveryClient = this.getOctokit(userGitHubToken);
      for (let attempt = 0; attempt < 8 && !workflowRunId; attempt++) {
        await new Promise((r) => setTimeout(r, 2000));
        workflowRunId = await this.findLatestWorkflowRunId(discoveryClient, owner, repo, testRunId);
      }
      if (!workflowRunId) {
        this.logger.warn(`Could not correlate GitHub run for TestRun ${testRunId}. Check the workflow run-name.`);
        await this.prisma.testRun.update({
          where: { id: testRunId },
          data: { status: "cancelled", completedAt: new Date() },
        });
        this.runsGateway?.broadcastRunFailed("", testRunId, "Could not link the GitHub run. Set the workflow run-name to TestPilot followed by the run_id input.");
        return;
      }
      await this.prisma.testRun.update({
        where: { id: testRunId },
        data: { githubWorkflowRunId: workflowRunId },
      });
    }

    // Fetch projectId upfront for broadcast calls
    const run = await this.prisma.testRun.findUnique({
      where: { id: testRunId },
      select: { projectId: true },
    });
    const projectId = run?.projectId ?? "";

    const octokit = this.getOctokit(userGitHubToken);
    let attempts = 0;

    this.logger.log(
      `Starting polling for TestRun ${testRunId} (GHA run: ${workflowRunId})`,
    );

    while (attempts < POLL_MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      attempts++;

      try {
        const { data: run } = await octokit.rest.actions.getWorkflowRun({
          owner,
          repo,
          run_id: Number(workflowRunId),
        });

        this.logger.debug(
          `Poll #${attempts}: TestRun ${testRunId} → GHA run ${workflowRunId} status=${run.status} conclusion=${run.conclusion}`,
        );

        if (run.status !== "completed") continue;

        // Map GHA conclusion to TestRun status
        const status = this.mapGhaConclusion(run.conclusion ?? "");

        // Calculate duration
        const durationMs =
          run.created_at && run.updated_at
            ? new Date(run.updated_at).getTime() -
              new Date(run.created_at).getTime()
            : null;

        // Get artifacts list (store for later import in Task 3.3/3.4)
        const artifactsUrl = run.artifacts_url;

        await this.prisma.testRun.update({
          where: { id: testRunId },
          data: {
            status,
            completedAt: new Date(run.updated_at),
            durationMs: durationMs ?? undefined,
            reportUrl: run.html_url,
            githubHeadSha: run.head_sha,
          },
        });

        this.logger.log(
          `TestRun ${testRunId} completed: status=${status}, duration=${durationMs}ms, artifacts=${artifactsUrl}`,
        );

        // Broadcast completion and send notifications
        const updatedRun = await this.prisma.testRun.findUnique({
          where: { id: testRunId },
          select: {
            projectId: true,
            status: true,
            passed: true,
            failed: true,
            total: true,
            durationMs: true,
            reportUrl: true,
          },
        });
        const passedCount = updatedRun?.passed ?? 0;
        const failedCount = updatedRun?.failed ?? 0;
        const totalTests = updatedRun?.total ?? 0;

        this.runsGateway?.broadcastRunCompleted(
          updatedRun?.projectId ?? projectId,
          testRunId,
          {
            status,
            passedCount,
            failedCount,
            totalTests,
            durationMs: updatedRun?.durationMs ?? null,
            reportUrl: updatedRun?.reportUrl,
          },
        );
        this.notificationService?.notifyRunCompleted({
          projectId: updatedRun?.projectId ?? projectId,
          runId: testRunId,
          status,
          passedCount,
          failedCount,
          totalTests,
          durationMs: updatedRun?.durationMs ?? null,
          reportUrl: updatedRun?.reportUrl,
        });

        // Schedule artifact download for Task 3.4 (async, non-blocking)
        this.downloadAndLinkArtifacts(
          testRunId,
          owner,
          repo,
          Number(workflowRunId),
          userGitHubToken,
        ).catch((err) =>
          this.logger.warn(
            `Artifact download error for TestRun ${testRunId}: ${err.message}`,
          ),
        );

        return;
      } catch (err: any) {
        this.logger.warn(
          `Polling attempt ${attempts} for TestRun ${testRunId} failed: ${err.message}`,
        );
      }
    }

    // Max attempts exceeded — mark as cancelled
    this.logger.error(
      `TestRun ${testRunId} polling timed out after ${POLL_MAX_ATTEMPTS} attempts`,
    );
    await this.prisma.testRun.update({
      where: { id: testRunId },
      data: { status: "cancelled", completedAt: new Date() },
    }).catch(() => {});
    this.runsGateway?.broadcastRunFailed(projectId, testRunId, "Polling timed out");
  }

  // ─── Task 3.3 & 3.4 — Download & Import Results + Artifacts ──────────────

  /**
   * Downloads JSON test results and artifact bundle from the completed GHA run,
   * stores test results in DB, and uploads media artifacts to storage.
   */
  public async downloadAndLinkArtifacts(
    testRunId: string,
    owner: string,
    repo: string,
    runId: number,
    userGitHubToken?: string,
  ): Promise<void> {
    const octokit = this.getOctokit(userGitHubToken);
    const { data } = await octokit.rest.actions.listWorkflowRunArtifacts({
      owner,
      repo,
      run_id: runId,
    });

    if (data.total_count === 0) {
      this.logger.debug(`No artifacts found for GHA run ${runId}`);
      return;
    }

    const preflightArtifact = data.artifacts.find(a => a.name === `testpilot-preflight-${testRunId}`);
    if (preflightArtifact) {
      try {
        const buffer = await this.artifactImportService.downloadArtifactBuffer(owner, repo, preflightArtifact.id, octokit);
        const entry = new AdmZip(buffer).getEntries().find(e => e.entryName.endsWith("testpilot-preflight.json"));
        if (entry && entry.header.size < 1000000) {
          const report = JSON.parse(entry.getData().toString("utf8"));
          if (["passed", "failed"].includes(report.status) && typeof report.code === "string" && typeof report.message === "string") {
            await this.prisma.testRun.update({ where: { id: testRunId }, data: { preflightResult: report } });
          }
        }
      } catch (err: any) {
        this.logger.warn(`Failed to import preflight for TestRun ${testRunId}: ${err.message}`);
      }
    }
    const reportArtifact = data.artifacts.find((a) =>
      a.name.startsWith("playwright-report"),
    );
    const jsonArtifact = data.artifacts.find((a) =>
      a.name.startsWith("test-results-json"),
    );

    this.logger.log(
      `Found ${data.total_count} artifacts for TestRun ${testRunId}: report=${reportArtifact?.name}, json=${jsonArtifact?.name}`,
    );

    // 1. Task 3.3 — Import Playwright JSON test results
    if (jsonArtifact) {
      try {
        const jsonZip = await this.artifactImportService.downloadArtifactBuffer(
          owner,
          repo,
          jsonArtifact.id,
          octokit,
        );
        const zip = new AdmZip(jsonZip);
        const jsonEntry = zip.getEntries().find((e) => e.entryName.endsWith(".json"));
        if (jsonEntry) {
          const jsonText = jsonEntry.getData().toString("utf8");
          await this.resultImportService.importResults(testRunId, jsonText);
          this.logger.log(`Successfully imported JSON test results for TestRun ${testRunId}`);
        }
      } catch (err: any) {
        this.logger.warn(
          `Failed to import JSON results for TestRun ${testRunId}: ${err.message}`,
        );
      }
    }

    // 2. Task 3.4 — Import media & trace artifacts into Storage
    if (reportArtifact) {
      try {
        await this.artifactImportService.downloadAndImportFromGha(
          testRunId,
          owner,
          repo,
          runId,
          octokit,
        );
        this.logger.log(`Successfully imported media artifacts for TestRun ${testRunId}`);
      } catch (err: any) {
        this.logger.warn(
          `Failed to import artifacts for TestRun ${testRunId}: ${err.message}`,
        );
      }
    }
  }

  /**
   * Manually imports Playwright JSON results from payload into a TestRun.
   */
  async importResults(
    testRunId: string,
    report: string | PlaywrightJsonReport,
  ) {
    return await this.resultImportService.importResults(testRunId, report);
  }

  /**
   * Manually imports artifact ZIP buffer into Storage and links to TestResults.
   */
  async importArtifacts(
    testRunId: string,
    zipBuffer: Buffer,
  ) {
    return await this.artifactImportService.importFromZipBuffer(testRunId, zipBuffer);
  }

  /**
   * Triggers re-sync of artifacts from GitHub Actions for a given run.
   */
  async syncArtifactsFromGha(projectId: string, runId: string, userGitHubToken?: string) {
    const run = await this.prisma.testRun.findFirst({
      where: { id: runId, projectId },
    });
    if (!run) throw new NotFoundException(`TestRun ${runId} not found`);
    if (!run.githubWorkflowRunId) {
      throw new BadRequestException(`TestRun ${runId} has no linked GitHub Actions workflow run`);
    }

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project?.githubTestRepo) {
      throw new BadRequestException(`Project has no connected GitHub repository`);
    }

    const [owner, repo] = project.githubTestRepo.split("/");
    await this.downloadAndLinkArtifacts(
      run.id,
      owner,
      repo,
      Number(run.githubWorkflowRunId),
      userGitHubToken,
    );

    return { success: true, testRunId: runId };
  }

  // ─── Task 3.7 — Flaky tests analysis ──────────────────────────────────────

  async getFlakyTests(projectId: string, windowSize: number = 20) {
    if (!this.flakyDetectionService) {
      return [];
    }
    return this.flakyDetectionService.detectFlakyTests(projectId, windowSize);
  }

  // ─── Task 3.11 — Classify failures in a test run ─────────────────────────

  async classifyFailures(projectId: string, runId: string): Promise<any> {
    const run = await this.prisma.testRun.findFirst({
      where: { id: runId, projectId },
    });
    if (!run) throw new NotFoundException(`TestRun ${runId} not found in project ${projectId}`);

    if (this.failureClassifierService) {
      return this.failureClassifierService.classifyRunFailures(runId);
    }
    return 0;
  }

  // ─── Task 3.2e — Get run status ───────────────────────────────────────────

  async getRunStatus(projectId: string, runId: string): Promise<any> {
    const run = await this.prisma.testRun.findFirst({
      where: { id: runId, projectId },
      include: {
        project: { select: { githubTestRepo: true } },
        environment: { select: { id: true, name: true } },
        results: {
          select: {
            id: true,
            status: true,
            durationMs: true,
            errorMessage: true,
            retryCount: true,
            flakyScore: true,
            failureCategory: true,
            failureClassificationReason: true,
            failedStepNumber: true,
            failedLocator: true,
            traceUrl: true,
            videoUrl: true,
            screenshotUrls: true,
            harUrl: true,
            consoleErrors: true,
            scenario: {
              select: {
                id: true,
                title: true,
                type: true,
                riskLevel: true,
              },
            },
            testFile: {
              select: {
                id: true,
                filePath: true,
              },
            },
            healingProposals: {
              select: {
                id: true,
                status: true,
                confidenceScore: true,
                selectedLocator: true,
              },
            },
          },
        },
      },
    });

    if (!run) throw new NotFoundException(`TestRun ${runId} not found in project ${projectId}`);
    return run;
  }

  // ─── Task 3.2f — List runs for a project ─────────────────────────────────

  async listRuns(projectId: string, dto: ListRunsDto): Promise<{ runs: Array<Prisma.TestRunGetPayload<{ include: { environment: { select: { id: true; name: true } }; _count: { select: { results: true } } } }>>; total: number; limit: number; offset: number }> {
    const where: any = { projectId };
    if (dto.status) where.status = dto.status;
    if (dto.environmentId) where.environmentId = dto.environmentId;

    const [runs, total] = await Promise.all([
      this.prisma.testRun.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: dto.limit ?? 20,
        skip: dto.offset ?? 0,
        include: {
          environment: { select: { id: true, name: true } },
          _count: { select: { results: true } },
        },
      }),
      this.prisma.testRun.count({ where }),
    ]);

    return { runs, total, limit: dto.limit ?? 20, offset: dto.offset ?? 0 };
  }

  // ─── Task 3.2g — Cancel a run ─────────────────────────────────────────────

  async cancelRun(projectId: string, runId: string) {
    const run = await this.prisma.testRun.findFirst({
      where: { id: runId, projectId },
    });
    if (!run) throw new NotFoundException(`TestRun ${runId} not found`);

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });

    // Cancel on GitHub Actions if we have a workflow run ID
    if (run.githubWorkflowRunId && project?.githubTestRepo) {
      const [owner, repo] = project.githubTestRepo.split("/");
      try {
        const octokit = this.getOctokit();
        await octokit.rest.actions.cancelWorkflowRun({
          owner,
          repo,
          run_id: Number(run.githubWorkflowRunId),
        });
        this.logger.log(
          `Cancelled GHA run ${run.githubWorkflowRunId} for TestRun ${runId}`,
        );
      } catch (err: any) {
        this.logger.warn(
          `Could not cancel GHA run ${run.githubWorkflowRunId}: ${err.message}`,
        );
      }
    }

    const updated = await this.prisma.testRun.update({
      where: { id: runId },
      data: { status: "cancelled", completedAt: new Date() },
    });

    return { success: true, testRunId: runId, status: updated.status };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private mapGhaConclusion(conclusion: string): string {
    switch (conclusion) {
      case "success":
        return "passed";
      case "failure":
        return "failed";
      case "cancelled":
        return "cancelled";
      case "timed_out":
        return "failed";
      case "skipped":
        return "cancelled";
      default:
        return "failed";
    }
  }
}

