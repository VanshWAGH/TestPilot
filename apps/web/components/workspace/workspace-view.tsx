"use client";

import { useEffect, useState } from "react";
import { RunsDashboard } from "@/components/runs/runs-dashboard";
import { ScenariosDashboard } from "@/components/scenarios/scenarios-dashboard";
import { DefectsDashboard } from "@/components/defects/defects-dashboard";
import { HealingDashboard } from "@/components/healing/healing-dashboard";
import { ScheduleDashboard } from "@/components/schedules/schedule-dashboard";
import { SettingsDashboard } from "@/components/settings/settings-dashboard";
import { Button } from "@/components/ui/button";
import Link from "next/link";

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
  pageCount?: number;
  testCount?: number;
  healthScore?: number;
  environments?: { id: string; name: string; isDefault: boolean }[];
}

export function useWorkspaceProjects() {
  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    async function load() {
      try {
        const projects: WorkspaceProject[] = [];
        let page = 1;
        let hasNextPage = true;
        while (hasNextPage) {
          const response = await fetch(`/api/projects?limit=100&page=${page}`, { cache: "no-store", signal: controller.signal });
          if (!response.ok) {
            const message = response.status === 502 || response.status === 503 || response.status === 504
              ? "The project service is temporarily unavailable."
              : "Could not load projects.";
            throw new Error(message + " (HTTP " + response.status + ") Please try again.");
          }
          const body = await response.json();
          const list = Array.isArray(body) ? body : body.data;
          if (!Array.isArray(list)) throw new Error("The project response could not be read.");
          projects.push(...list);
          hasNextPage = Boolean(body.meta?.hasNextPage) && list.length > 0;
          page++;
        }
        if (!controller.signal.aborted) setProjects(projects);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load projects.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);
  return { projects, loading, error, refresh: () => setRevision((n) => n + 1) };
}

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
  if (error) return <WorkspaceError message={error} retry={refresh} />;
  if (!projects.length) return <div className="rounded-xl border bg-card p-8 space-y-3">
    <h1 className="text-xl font-semibold">Create your first project</h1>
    <p className="text-sm text-muted-foreground">Add a target application to start managing its quality checks.</p>
    <Link href="/projects/new"><Button>New project</Button></Link>
  </div>;
  const requestedId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("projectId") : null;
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

