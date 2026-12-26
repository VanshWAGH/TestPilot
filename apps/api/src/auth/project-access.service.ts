import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

export function workspaceIdsForUser(user: any): string[] {
  return [...new Set<string>([
    ...(user?.ownedWorkspaces ?? []).map((w: any) => w.id),
    ...(user?.memberships ?? []).map((m: any) => m.workspaceId),
  ])];
}

@Injectable()
export class ProjectAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async authorize(request: any, user: any): Promise<void> {
    const params = request.params ?? {};
    const route = String(request.route?.path ?? "");
    const workspaceIds = workspaceIdsForUser(user);
    let projectId: string | undefined = params.projectId;
    if (!projectId && route.includes("projects/:id")) projectId = params.id;
    const queryProjectId = request.query?.projectId;
    if (!projectId && typeof queryProjectId === "string") projectId = queryProjectId;

    const bodyDefectId = route.includes("defects/verification-result") ? request.body?.defectId : undefined;
    const childLookups: Array<() => Promise<{ projectId: string } | null>> = [];
    if (typeof bodyDefectId === "string") childLookups.push(() => this.prisma.defect.findUnique({ where: { id: bodyDefectId }, select: { projectId: true } }));
    if (params.jobId) childLookups.push(() => this.prisma.crawlJob.findUnique({ where: { id: params.jobId }, select: { projectId: true } }));
    if (params.defectId) childLookups.push(() => this.prisma.defect.findUnique({ where: { id: params.defectId }, select: { projectId: true } }));
    if (params.runId) childLookups.push(() => this.prisma.testRun.findUnique({ where: { id: params.runId }, select: { projectId: true } }));
    if (params.pageId) childLookups.push(() => this.prisma.page.findUnique({ where: { id: params.pageId }, select: { projectId: true } }));
    if (params.scenarioId) childLookups.push(() => this.prisma.scenario.findUnique({ where: { id: params.scenarioId }, select: { projectId: true } }));
    if (params.proposalId) childLookups.push(() => this.prisma.healingProposal.findUnique({ where: { id: params.proposalId }, select: { projectId: true } }));
    if (params.envId) childLookups.push(() => this.prisma.environment.findUnique({ where: { id: params.envId }, select: { projectId: true } }));
    if (params.testFileId) childLookups.push(() => this.prisma.testFile.findUnique({ where: { id: params.testFileId }, select: { scenario: { select: { projectId: true } } } }).then(f => f ? { projectId: f.scenario.projectId } : null));
    if (route.includes("schedules/:id") && params.id) childLookups.push(() => this.prisma.schedule.findUnique({ where: { id: params.id }, select: { projectId: true } }));

    if (typeof request.body?.environmentId === "string" && request.body.environmentId) {
      const id = request.body.environmentId;
      childLookups.push(() => this.prisma.environment.findUnique({ where: { id }, select: { projectId: true } }));
    }

    for (const lookup of childLookups) {
      const child = await lookup();
      if (!child || (projectId && child.projectId !== projectId)) throw new NotFoundException("Resource not found in this project");
      projectId = child.projectId;
    }
    if (!projectId) return;
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { workspaceId: true } });
    if (!project) throw new NotFoundException("Project not found");
    if (!workspaceIds.includes(project.workspaceId)) throw new ForbiddenException("You do not have access to this project");
  }
}
