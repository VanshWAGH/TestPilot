import { describe, expect, it, vi } from "vitest";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { ProjectAccessService, workspaceIdsForUser } from "./project-access.service";

describe("ProjectAccessService", () => {
  const user = { ownedWorkspaces: [{ id: "own" }], memberships: [{ workspaceId: "shared" }] };
  function createService(workspaceId = "own") {
    const prisma = {
      project: { findUnique: vi.fn().mockResolvedValue({ workspaceId }) },
      defect: { findUnique: vi.fn().mockResolvedValue({ projectId: "other-project" }) },
    };
    return { service: new ProjectAccessService(prisma as any), prisma };
  }

  it("accepts owned and shared workspaces", async () => {
    expect(workspaceIdsForUser(user)).toEqual(["own", "shared"]);
    const { service } = createService("shared");
    await expect(service.authorize({ params: { projectId: "p" } }, user)).resolves.toBeUndefined();
  });

  it("denies another workspace and users without memberships", async () => {
    const { service } = createService("other");
    await expect(service.authorize({ params: { projectId: "p" } }, user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorize({ params: { projectId: "p" } }, undefined)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a child from a different project", async () => {
    const { service } = createService();
    await expect(service.authorize({ params: { projectId: "p", defectId: "d" } }, user)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("checks standalone resource routes and project query filters", async () => {
    const { service, prisma } = createService("other");
    await expect(service.authorize({ params: { defectId: "d" } }, user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.authorize({ query: { projectId: "p" } }, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.project.findUnique).toHaveBeenCalledTimes(2);
  });

  it("checks project IDs on environment routes", async () => {
    const { service } = createService("other");
    await expect(service.authorize({ route: { path: "/projects/:id/environments" }, params: { id: "p" } }, user)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
