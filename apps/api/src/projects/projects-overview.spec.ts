import { describe, expect, it, vi } from "vitest";
import { ProjectsService } from "./projects.service";

describe("workspace overview", () => {
  it("scopes every activity query to the authenticated workspace", async () => {
    const prisma = {
      testRun: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(2) },
      defect: { count: vi.fn().mockResolvedValue(3) },
    };
    const service = new ProjectsService(prisma as any);
    const result = await service.overview({
      id: "user", clerkId: "user", email: "user@example.com",
      ownedWorkspaces: [{ id: "workspace" }], memberships: [],
    });
    expect(prisma.testRun.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { project: { workspaceId: "workspace" } }, take: 50,
    }));
    expect(prisma.defect.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ project: { workspaceId: "workspace" } }),
    }));
    for (const [query] of prisma.testRun.count.mock.calls) {
      expect(query).toMatchObject({ where: { project: { workspaceId: "workspace" } } });
    }
    expect(result.openDefects).toBe(3);
    expect(result.days).toHaveLength(7);
    expect(result.days.every(day => day.count === 2)).toBe(true);
  });
  it("rejects users without a workspace before querying", async () => {
    const service = new ProjectsService({} as any);
    await expect(service.overview({
      id: "user", clerkId: "user", email: "user@example.com", ownedWorkspaces: [], memberships: [],
    })).rejects.toThrow();
  });
});
