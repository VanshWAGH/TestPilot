"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspaceProjects, WorkspaceError } from "@/components/workspace/workspace-view";
import { ProjectsGrid } from "./projects-grid";
import type { ProjectCardData } from "./project-card";

export function ProjectsWorkspace() {
  const { projects, loading, error, refresh } = useWorkspaceProjects();
  const [query, setQuery] = useState("");
  const [searchResult, setSearchResult] = useState<{ query: string; projects: typeof projects } | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [searchRevision, setSearchRevision] = useState(0);
  const term = query.trim();
  useEffect(() => {
    if (!term) { setSearchResult(null); setSearchError(false); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const matches: typeof projects = [];
        let page = 1;
        let more = true;
        while (more) {
          const params = new URLSearchParams({ limit: "100", page: String(page), search: term });
          const response = await fetch("/api/projects?" + params, { cache: "no-store", signal: controller.signal });
          if (!response.ok) throw new Error("Search unavailable");
          const body = await response.json();
          if (!Array.isArray(body.data)) throw new Error("Invalid search response");
          matches.push(...body.data);
          more = Boolean(body.meta?.hasNextPage) && body.data.length > 0;
          page++;
        }
        if (!controller.signal.aborted) { setSearchResult({ query: term, projects: matches }); setSearchError(false); }
      } catch {
        if (!controller.signal.aborted) setSearchError(true);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, searchRevision]);
  // Filter the cached list immediately while the server search is in flight.
  const displayed = searchResult?.query === term ? searchResult.projects : projects;
  const cards: ProjectCardData[] = displayed.map((p) => ({
    id: p.id, name: p.name, baseUrl: p.baseUrl,
    defaultEnvironment: p.environments?.find((e) => e.isDefault)?.name ?? "staging",
    environmentNames: p.environments?.map(e => e.name),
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
      : error && !projects.length ? <WorkspaceError message={error} retry={refresh} />
      : <><ProjectsGrid projects={cards} onChange={() => { setSearchResult(null); setSearchRevision(n => n + 1); refresh(); }} query={query} onQueryChange={setQuery} />{searchError && term && <p role="status" className="text-sm text-muted-foreground">Server search is unavailable. Showing matches from the loaded projects.</p>}</>}
  </div>;
}
