"use client";
import { rememberedWorkspaceProject } from "./project-selection";

import { useCachedWorkspaceProjects } from "./project-cache";
const RunsDashboard = dynamic(() => import("@/components/runs/runs-dashboard").then(m => m.RunsDashboard));
const ScenariosDashboard = dynamic(() => import("@/components/scenarios/scenarios-dashboard").then(m => m.ScenariosDashboard));
const DefectsDashboard = dynamic(() => import("@/components/defects/defects-dashboard").then(m => m.DefectsDashboard));
const HealingDashboard = dynamic(() => import("@/components/healing/healing-dashboard").then(m => m.HealingDashboard));
const ScheduleDashboard = dynamic(() => import("@/components/schedules/schedule-dashboard").then(m => m.ScheduleDashboard));
const SettingsDashboard = dynamic(() => import("@/components/settings/settings-dashboard").then(m => m.SettingsDashboard));
import { Button } from "@/components/ui/button";
import Link from "next/link";
import dynamic from "next/dynamic";

export interface WorkspaceProject {
  id: string;
  name: string;
  baseUrl: string;
  githubTestRepo?: string | null;
  githubDefectRepo?: string | null;
  autoHealMode?: string;
  maxPages?: number;
  crawlDepth?: number;
  testTypes?: string[];
  lastCrawlAt?: string | null;
  lastRunAt?: string | null;
  lastRunStatus?: string | null;
  pageCount?: number;
  testCount?: number;
  healthScore?: number;
  environments?: { id: string; name: string; isDefault: boolean }[];
}

export const useWorkspaceProjects = useCachedWorkspaceProjects;

export function WorkspaceError({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert" className="rounded-xl border border-destructive/30 bg-card p-6 space-y-3">
    <h2 className="font-semibold">Workspace unavailable</h2>
    <p className="text-sm text-muted-foreground">{message}</p>
    <Button variant="outline" onClick={retry}>Try again</Button>
  </div>;
}

type View = "runs" | "scenarios" | "defects" | "healing" | "schedules" | "settings";

export function WorkspaceView({ view }: { view: View }) {
  const { projects, loading, error, refresh } = useWorkspaceProjects();
  if (loading) return <p role="status" className="text-sm text-muted-foreground">Loading workspace projects…</p>;
  if (error && !projects.length) return <WorkspaceError message={error} retry={refresh} />;
  if (!projects.length) return <div className="rounded-xl border bg-card p-8 space-y-3">
    <h1 className="text-xl font-semibold">Create your first project</h1>
    <p className="text-sm text-muted-foreground">Add a target application to start managing its quality checks.</p>
    <Link href="/projects/new"><Button>New project</Button></Link>
  </div>;
  const requestedId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("projectId") || rememberedWorkspaceProject() : null;
  const ordered = (requestedId ? [...projects].sort((a, b) => Number(b.id === requestedId) - Number(a.id === requestedId)) : projects).map((p) => ({ ...p, githubTestRepo: p.githubTestRepo ?? undefined, githubDefectRepo: p.githubDefectRepo ?? undefined }));
  switch (view) {
    case "runs": return <RunsDashboard initialProjects={ordered} openTrigger={typeof window !== "undefined" && new URLSearchParams(window.location.search).get("action") === "run"} />;
    case "scenarios": return <ScenariosDashboard initialProjects={ordered} />;
    case "defects": return <DefectsDashboard initialProjects={ordered} />;
    case "healing": return <HealingDashboard initialProjects={ordered} />;
    case "schedules": return <ScheduleDashboard initialProjects={ordered} />;
    case "settings": return <SettingsDashboard initialProjects={ordered} />;
  }
}

