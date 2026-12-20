"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceProjects, WorkspaceError } from "@/components/workspace/workspace-view";
import { ProjectsGrid } from "./projects-grid";
import type { ProjectCardData } from "./project-card";

export function ProjectsWorkspace() {
  const { projects, loading, error, refresh } = useWorkspaceProjects();
  const cards: ProjectCardData[] = projects.map((p) => ({
    id: p.id, name: p.name, baseUrl: p.baseUrl,
    defaultEnvironment: p.environments?.find((e) => e.isDefault)?.name ?? "staging",
    crawlDepth: p.crawlDepth ?? 2, testTypes: p.testTypes ?? [],
    githubTestRepo: p.githubTestRepo ?? "", autoHealMode: p.autoHealMode ?? "off",
    lastCrawlAt: p.lastCrawlAt ?? null, lastRunAt: p.lastRunAt ?? null,
    pageCount: p.pageCount ?? 0, testCount: p.testCount ?? 0, healthScore: p.healthScore ?? 0,
  }));
  return <div className="space-y-6 max-w-7xl mx-auto">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-3xl font-bold tracking-tight">Projects</h1><p className="text-sm text-muted-foreground mt-2">Manage target applications and their test suites.</p></div>
      <Link href="/projects/new"><Button className="gap-2"><Plus className="h-4 w-4" /> New project</Button></Link>
    </div>
    {loading ? <p role="status" className="text-sm text-muted-foreground">Loading projects…</p>
      : error ? <WorkspaceError message={error} retry={refresh} />
      : <ProjectsGrid projects={cards} onChange={refresh} />}
  </div>;
}
