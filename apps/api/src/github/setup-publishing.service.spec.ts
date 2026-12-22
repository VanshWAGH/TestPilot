import { describe, expect, it, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { SetupPublishingService } from "./setup-publishing.service";

const file = { path: "tests/example.spec.ts", content: "test('example', () => {});" };
const input = { repository: "alice/tests", branch: "main", files: [file] };
const hash = (text: string) => createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0").update(text).digest("hex");

describe("setup publishing", () => {
  const prisma = { project: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() } };
  const gh = {
    rest: {
      repos: { listForAuthenticatedUser: vi.fn(), get: vi.fn() },
      git: { getRef: vi.fn(), getCommit: vi.fn(), getTree: vi.fn(), createTree: vi.fn(), createCommit: vi.fn(), createRef: vi.fn() },
      pulls: { create: vi.fn(), list: vi.fn(), get: vi.fn() }
    }
  };
  let service: SetupPublishingService;
  beforeEach(() => {
    vi.resetAllMocks();
    prisma.project.findFirst.mockResolvedValue({ id: "project" });
    prisma.project.update.mockResolvedValue({});
    gh.rest.repos.get.mockResolvedValue({ data: { permissions: { push: true } } });
    gh.rest.git.getRef.mockImplementation(async ({ ref }) => { if (ref === "heads/main") return { data: { object: { sha: "base" } } }; throw { status: 404 }; });
    gh.rest.git.getCommit.mockResolvedValue({ data: { tree: { sha: "tree" } } });
    gh.rest.git.getTree.mockResolvedValue({ data: { tree: [], truncated: false } });
    gh.rest.git.createTree.mockResolvedValue({ data: { sha: "new-tree" } });
    gh.rest.git.createCommit.mockResolvedValue({ data: { sha: "commit" } });
    gh.rest.git.createRef.mockResolvedValue({});
    gh.rest.pulls.list.mockResolvedValue({ data: [] });
    gh.rest.pulls.create.mockResolvedValue({ data: { html_url: "https://github.com/alice/tests/pull/1", number: 1 } });
    service = new SetupPublishingService(prisma as any);
    service.octokitFactory = () => gh as any;
  });

  it("requires a GitHub session and project edit access", async () => {
    await expect(service.preview("project", input, "user")).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.project.findFirst.mockResolvedValue(null);
    await expect(service.preview("project", input, "user", "token")).rejects.toBeInstanceOf(NotFoundException);
    expect(gh.rest.repos.get).not.toHaveBeenCalled();
  });
  it("lists writable active repositories", async () => {
    gh.rest.repos.listForAuthenticatedUser.mockResolvedValue({ data: [
      { full_name: "alice/tests", default_branch: "main", private: true, permissions: { push: true } },
      { full_name: "other/read", permissions: { push: false } },
      { full_name: "alice/archive", archived: true, permissions: { push: true } }
    ] });
    expect((await service.repositories("project", "user", "token"))?.repositories).toHaveLength(1);
  });
  it("compares git blob hashes and rejects unreviewed replacements", async () => {
    gh.rest.git.getTree.mockResolvedValue({ data: { truncated: false, tree: [
      { path: file.path, type: "blob", mode: "100644", sha: hash("old") }
    ] } });
    const preview = await service.preview("project", input, "user", "token");
    expect(preview?.changes).toEqual([{ path: file.path, state: "different" }]);
    await expect(service.publish("project", { ...input, baseSha: "base", reviewedPaths: [] }, "user", "token")).rejects.toBeInstanceOf(BadRequestException);
    expect(gh.rest.git.createRef).not.toHaveBeenCalled();
    gh.rest.git.getTree.mockResolvedValue({ data: { truncated: false, tree: [
      { path: file.path, type: "blob", mode: "100644", sha: hash(file.content) }
    ] } });
    expect((await service.preview("project", input, "user", "token"))?.changes[0].state).toBe("unchanged");
  });
  it("publishes a new branch and PR after review", async () => {
    const result = await service.publish("project", { ...input, baseSha: "base", reviewedPaths: [] }, "user", "token");
    expect(result).toMatchObject({ pullRequestUrl: "https://github.com/alice/tests/pull/1" });
    expect(gh.rest.git.createRef).toHaveBeenCalledWith(expect.objectContaining({ ref: expect.stringMatching(/^refs\/heads\/testpilot\//) }));
    expect(gh.rest.pulls.create).toHaveBeenCalledWith(expect.objectContaining({ base: "main" }));
    expect(prisma.project.update).toHaveBeenCalled();
  });
  it("connects an identical repository without opening a pull request", async () => {
    gh.rest.git.getTree.mockResolvedValue({ data: { truncated: false, tree: [
      { path: file.path, type: "blob", mode: "100644", sha: hash(file.content) }
    ] } });
    expect(await service.publish("project", { ...input, baseSha: "base", reviewedPaths: [] }, "user", "token"))
      .toMatchObject({ connected: true, repository: "alice/tests" });
    expect(gh.rest.pulls.create).not.toHaveBeenCalled();
    expect(prisma.project.update).toHaveBeenCalled();
  });
  it("reports merge status only for the connected repository", async () => {
    prisma.project.findUnique.mockResolvedValue({ githubTestRepo: "alice/tests" });
    gh.rest.pulls.get.mockResolvedValue({ data: { merged: true, state: "closed" } });
    expect(await service.pullRequestStatus("project", { repository: "alice/tests", number: 1 }, "user", "token")).toEqual({ state: "merged" });
    await expect(service.pullRequestStatus("project", { repository: "other/tests", number: 1 }, "user", "token")).rejects.toBeInstanceOf(BadRequestException);
  });
  it("reuses an existing pull request on retry", async () => {
    gh.rest.pulls.list.mockResolvedValue({ data: [{ html_url: "https://github.com/alice/tests/pull/2", number: 2 }] });
    const result = await service.publish("project", { ...input, baseSha: "base", reviewedPaths: [] }, "user", "token");
    expect(result).toMatchObject({ number: 2 });
    expect(gh.rest.git.createRef).not.toHaveBeenCalled();
    expect(gh.rest.pulls.create).not.toHaveBeenCalled();
  });
  it("explains missing workflow authorization", async () => {
    gh.rest.repos.get.mockResolvedValue({ data: { permissions: { push: true } }, headers: { "x-oauth-scopes": "repo, read:user" } });
    await expect(service.preview("project", { ...input, files: [{ path: ".github/workflows/regression.yml", content: "name: test" }] }, "user", "token")).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("rejects stale previews, unsafe paths and read-only repositories", async () => {
    await expect(service.publish("project", { ...input, baseSha: "old", reviewedPaths: [] }, "user", "token")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.preview("project", { ...input, files: [{ path: "../evil", content: "x" }] }, "user", "token")).rejects.toBeInstanceOf(BadRequestException);
    gh.rest.repos.get.mockResolvedValue({ data: { permissions: { push: false } } });
    await expect(service.preview("project", input, "user", "token")).rejects.toBeInstanceOf(ForbiddenException);
    expect(gh.rest.git.createRef).not.toHaveBeenCalled();
  });
});
