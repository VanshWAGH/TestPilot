import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Octokit } from "@octokit/rest";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

export interface PublishFile { path: string; content: string }
export interface PublishRequest {
  repository: string;
  branch: string;
  files: PublishFile[];
  baseSha?: string;
  reviewedPaths?: string[];
}

@Injectable()
export class SetupPublishingService {
  private readonly logger = new Logger(SetupPublishingService.name);
  public octokitFactory: (token: string) => Octokit = (token: string) => new Octokit({ auth: token });

  constructor(private readonly prisma: PrismaService) {}

  private async authorize(projectId: string, userId?: string, token?: string) {
    if (!userId || !token) throw new UnauthorizedException("Sign in with GitHub to connect a repository.");
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspace: { OR: [{ ownerId: userId }, { members: { some: { userId, role: { in: ["owner", "admin", "member"] } } } }] } },
      select: { id: true },
    });
    if (!project) throw new NotFoundException("Project not found or you do not have edit access.");
    return this.octokitFactory(token);
  }

  private parseRequest(body: unknown): PublishRequest {
    const value = body as Partial<PublishRequest> | null;
    if (!value || typeof value.repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.repository) ||
      value.repository.split("/").some(p => p === "." || p === "..") ||
      typeof value.branch !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_./-]{0,199}$/.test(value.branch) ||
      value.branch.includes("..") || value.branch.endsWith("/") || value.branch.endsWith(".lock") ||
      !Array.isArray(value.files) || !value.files.length || value.files.length > 500) {
      throw new BadRequestException("Choose a valid repository and base branch and provide setup files.");
    }
    const seen = new Set<string>();
    let bytes = 0;
    for (const f of value.files) {
      if (!f || typeof f.path !== "string" || typeof f.content !== "string" ||
          !/^[A-Za-z0-9_./-]+$/.test(f.path) || f.path.startsWith("/") ||
          f.path.split("/").some(p => !p || p === "." || p === ".." || p.toLowerCase() === ".git") ||
          (f.path.startsWith(".github/") && f.path !== ".github/workflows/regression.yml") ||
          seen.has(f.path)) throw new BadRequestException("Setup files must have unique, safe relative paths.");
      seen.add(f.path);
      bytes += Buffer.byteLength(f.content, "utf8");
    }
    if (bytes > 1024 * 1024) throw new BadRequestException("The setup bundle exceeds 1 MB.");
    return value as PublishRequest;
  }

  private githubError(error: any): never {
    if (error?.status === 401) throw new UnauthorizedException("Your GitHub session expired. Sign out and sign in with GitHub again.");
    if (error?.status === 403) throw new ForbiddenException("GitHub denied access. Check repository write access, OAuth organization approval and API rate limits.");
    if (error?.status === 404) throw new NotFoundException("GitHub could not find the repository or branch. Check access and the base branch.");
    if (error?.status === 422) throw new BadRequestException("GitHub rejected the change. Check branch rules and GitHub workflow permissions, then retry.");
    throw error;
  }

  async repositories(projectId: string, userId?: string, token?: string) {
    const gh = await this.authorize(projectId, userId, token);
    try {
      const repos = [];
      for (let page = 1; page <= 5; page++) {
        const { data } = await gh.rest.repos.listForAuthenticatedUser({
          per_page: 100, page, sort: "updated", affiliation: "owner,collaborator,organization_member",
        });
        repos.push(...data.filter(r => !r.archived && !r.disabled && r.permissions?.push).map(r => ({
          fullName: r.full_name, defaultBranch: r.default_branch, private: r.private,
        })));
        if (data.length < 100) return { repositories: repos, truncated: false };
      }
      return { repositories: repos, truncated: true };
    } catch (error) { this.githubError(error); }
  }

  private async inspect(gh: Octokit, input: PublishRequest) {
    const [owner, repo] = input.repository.split("/");
    const { data: repository, headers } = await gh.rest.repos.get({ owner, repo });
    if (repository.archived || repository.disabled || !repository.permissions?.push) {
      throw new ForbiddenException("You need write access to an active repository to publish.");
    }
    const { data: ref } = await gh.rest.git.getRef({ owner, repo, ref: "heads/" + input.branch });
    const { data: commit } = await gh.rest.git.getCommit({ owner, repo, commit_sha: ref.object.sha });
    const { data: tree } = await gh.rest.git.getTree({ owner, repo, tree_sha: commit.tree.sha, recursive: "1" });
    if (tree.truncated) throw new BadRequestException("This repository is too large to compare safely. Use a smaller test repository.");
    const entries = new Map(tree.tree.map(e => [e.path, e]));
    const changes = input.files.map(f => {
      const entry = entries.get(f.path);
      if (entry && (entry.type !== "blob" || !["100644", "100755"].includes(entry.mode || ""))) {
        throw new BadRequestException("Cannot replace a directory or special file at " + f.path);
      }
      for (const parent of f.path.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"))) {
        const parentEntry = entries.get(parent);
        if (parentEntry && parentEntry.type !== "tree") throw new BadRequestException("A file blocks the path " + f.path);
      }
      const content = Buffer.from(f.content, "utf8");
      const sha = createHash("sha1").update("blob " + content.length + "\0").update(content).digest("hex");
      return { path: f.path, state: !entry ? "new" as const : entry.sha === sha ? "unchanged" as const : "different" as const };
    });
    const scopes = headers?.["x-oauth-scopes"];
    if (typeof scopes === "string" && !scopes.split(",").map(scope => scope.trim()).includes("workflow") &&
        changes.some(change => change.path === ".github/workflows/regression.yml" && change.state !== "unchanged")) {
      throw new ForbiddenException("GitHub workflow permission is missing. Sign out and sign in again, then approve workflow access.");
    }
    return { owner, repo, baseSha: ref.object.sha, treeSha: commit.tree.sha, changes };
  }

  async preview(projectId: string, body: unknown, userId?: string, token?: string) {
    const gh = await this.authorize(projectId, userId, token);
    const input = this.parseRequest(body);
    try {
      const { baseSha, changes } = await this.inspect(gh, input);
      return { baseSha, changes };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ForbiddenException) throw error;
      this.githubError(error);
    }
  }

  async pullRequestStatus(projectId: string, body: unknown, userId?: string, token?: string) {
    const gh = await this.authorize(projectId, userId, token);
    const value = body as { repository?: unknown; number?: unknown } | null;
    if (!value || typeof value.repository !== "string" ||
        !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.repository) ||
        !Number.isSafeInteger(value.number) || Number(value.number) < 1) {
      throw new BadRequestException("Provide a repository and pull request number.");
    }
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { githubTestRepo: true } });
    if (project?.githubTestRepo?.toLowerCase() !== value.repository.toLowerCase()) {
      throw new BadRequestException("The repository is not connected to this project.");
    }
    const [owner, repo] = value.repository.split("/");
    try {
      const { data: pr } = await gh.rest.pulls.get({ owner, repo, pull_number: Number(value.number) });
      return { state: pr.merged ? "merged" : pr.state === "closed" ? "closed" : "open" };
    } catch (error) { this.githubError(error); }
  }

  async publish(projectId: string, body: unknown, userId?: string, token?: string) {
    const gh = await this.authorize(projectId, userId, token);
    const input = this.parseRequest(body);
    if (!input.baseSha || !Array.isArray(input.reviewedPaths)) {
      throw new BadRequestException("Preview and review the repository changes first.");
    }
    try {
      const { owner, repo, baseSha, treeSha, changes } = await this.inspect(gh, input);
      if (baseSha !== input.baseSha) throw new BadRequestException("The base branch changed. Refresh the preview before publishing.");
      const different = changes.filter(c => c.state === "different").map(c => c.path);
      if (different.some(path => !input.reviewedPaths!.includes(path))) {
        throw new BadRequestException("Review every existing file that will be replaced.");
      }
      const changed = new Set(changes.filter(c => c.state !== "unchanged").map(c => c.path));
      if (!changed.size) {
        await this.prisma.project.update({ where: { id: projectId }, data: {
          githubTestRepo: input.repository, githubBranch: input.branch, githubOwner: owner,
        } });
        return { repository: input.repository, connected: true as const, linked: true };
      }
      const digest = createHash("sha256").update(projectId).update(baseSha)
        .update(JSON.stringify([...input.files].sort((a, b) => a.path.localeCompare(b.path)))).digest("hex").slice(0, 16);
      const branch = "testpilot/setup-" + digest;
      const { data: existingPrs } = await gh.rest.pulls.list({ owner, repo, head: owner + ":" + branch, base: input.branch, state: "open" });
      let pr: { html_url: string; number: number } | undefined = existingPrs[0];
      if (!pr) {
        const { data: tree } = await gh.rest.git.createTree({
          owner, repo, base_tree: treeSha,
          tree: input.files.filter(f => changed.has(f.path)).map(f => ({ path: f.path, mode: "100644" as const, type: "blob" as const, content: f.content })),
        });
        let existingRef: { object: { sha: string } } | undefined;
        try { existingRef = (await gh.rest.git.getRef({ owner, repo, ref: "heads/" + branch })).data; }
        catch (error: any) { if (error?.status !== 404) throw error; }
        if (existingRef) {
          const { data: existingCommit } = await gh.rest.git.getCommit({ owner, repo, commit_sha: existingRef.object.sha });
          if (existingCommit.tree.sha !== tree.sha) throw new BadRequestException("The publishing branch was changed. Review it on GitHub before retrying.");
        } else {
          const { data: commit } = await gh.rest.git.createCommit({ owner, repo, message: "Set up TestPilot Playwright automation", tree: tree.sha, parents: [baseSha] });
          await gh.rest.git.createRef({ owner, repo, ref: "refs/heads/" + branch, sha: commit.sha });
        }
        const response = await gh.rest.pulls.create({
        owner, repo, head: branch, base: input.branch, title: "Set up TestPilot Playwright automation",
        body: "Generated by TestPilot. Review the tests, configuration and GitHub Actions workflow before merging.",
        });
        pr = response.data;
      }
      let linked = true;
      try {
        await this.prisma.project.update({ where: { id: projectId }, data: {
          githubTestRepo: input.repository, githubBranch: input.branch, githubOwner: owner,
        } });
      } catch (error) {
        linked = false;
        this.logger.warn("Pull request created, but project repository could not be saved.");
      }
      return { pullRequestUrl: pr.html_url, number: pr.number, branch, repository: input.repository, linked };
    } catch (error) {
      if (error instanceof BadRequestException || error instanceof ForbiddenException) throw error;
      this.githubError(error);
    }
  }
}
