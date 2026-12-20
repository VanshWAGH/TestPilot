"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, Bug, CheckCircle2, FolderGit2, Layers, Plus, RefreshCw, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWorkspaceProjects, WorkspaceError } from "./workspace-view";

interface Run { id: string; projectId: string; status: string; createdAt: string }

export function WorkspaceOverview() {
  const { projects, loading, error, refresh } = useWorkspaceProjects();
  const [runs, setRuns] = useState<Run[]>([]);
  const [defects, setDefects] = useState<number | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(false);

  useEffect(() => {
    if (loading || error) return;
    const controller = new AbortController();
    setActivityLoading(true);
    setActivityError(false);
    async function load() {
      try {
        const [lists, defectResponse] = await Promise.all([
          Promise.all(projects.map(async p => {
            const response = await fetch(`/api/runs/projects/${p.id}/runs?limit=50`, { cache: "no-store", signal: controller.signal });
            if (!response.ok) throw new Error("Runs unavailable");
            const data = await response.json();
            return (Array.isArray(data) ? data : data.runs ?? []) as Run[];
          })),
          fetch("/api/defects/defects", { cache: "no-store", signal: controller.signal }),
        ]);
        if (!defectResponse.ok) throw new Error("Defects unavailable");
        const items = await defectResponse.json();
        if (!Array.isArray(items)) throw new Error("Invalid defect response");
        if (controller.signal.aborted) return;
        setRuns(lists.flat().sort((a,b) => b.createdAt.localeCompare(a.createdAt)));
        setDefects(items.filter((d: { status: string }) => !["closed", "qa_passed"].includes(d.status)).length);
      } catch {
        if (!controller.signal.aborted) { setActivityError(true); setRuns([]); setDefects(null); }
      } finally { if (!controller.signal.aborted) setActivityLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [projects, loading, error]);

  const completed = runs.filter(r => r.status === "passed" || r.status === "failed");
  const passRate = completed.length ? Math.round(completed.filter(r => r.status === "passed").length / completed.length * 100) + "%" : "—";
  const days = (() => {
    const today = new Date();
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(today);
      day.setUTCDate(today.getUTCDate() - 6 + index);
      const key = day.toISOString().slice(0,10);
      return { key, label: day.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
        count: completed.filter(r => r.createdAt.slice(0,10) === key).length };
    });
  })();
  const maximum = Math.max(1, ...days.map(d => d.count));
  const unavailable = loading || activityLoading || activityError;
  const metrics = [
    { label: "Projects", value: loading ? "…" : projects.length, caption: "Across workspace", icon: FolderGit2, href: "/projects", tone: "violet" },
    { label: "Pass rate", value: unavailable ? "—" : passRate, caption: "Recent completed runs", icon: CheckCircle2, href: "/runs", tone: "green" },
    { label: "Test runs", value: unavailable ? "—" : runs.length, caption: "Recent runs sampled", icon: Activity, href: "/runs", tone: "violet" },
    { label: "Open defects", value: defects ?? "—", caption: "Awaiting resolution", icon: Bug, href: "/defects", tone: "amber" },
  ];
  const nextProject = projects.find(p => !p.pageCount) ?? projects[0];
  return <div className="overview-page">
    <div className="overview-heading">
      <div><h1>Quality overview</h1><p>Your workspace activity and project health at a glance.</p></div>
      <Link href="/projects/new" className={buttonVariants({ size: "lg", className: "gap-2" })}><Plus size={17} /> New project</Link>
    </div>
    {!loading && !error && <div className="setup-banner">
      <span className="setup-icon"><Sparkles size={22} /></span>
      <div className="flex-1"><h2>{projects.length ? "Continue your quality workflow" : "Build your first test workflow"}</h2>
        <p>{projects.length ? "Discover pages and review generated test scenarios for your project." : "Connect an application, discover pages, and review AI-generated scenarios."}</p></div>
      <Link className={buttonVariants({ variant: "outline", size: "lg" })}
        href={nextProject ? `/crawler?projectId=${nextProject.id}` : "/projects/new"}>
        {projects.length ? "Open crawler" : "Set up project"} <ArrowRight size={16} />
      </Link>
    </div>}
    {error && <WorkspaceError message={error} retry={refresh} />}
    {activityError && <div role="alert" className="activity-warning">Activity could not be loaded.
      <button onClick={refresh}><RefreshCw size={15} /> Retry</button></div>}
    <div className="overview-metrics">
      {metrics.map(({ label, value, caption, icon: Icon, href, tone }) => <Link href={href} key={label} className="metric-link">
        <Card className="metric-card"><div className="metric-label">{label}<span className={"metric-icon " + tone}><Icon size={17} /></span></div>
          <div className="metric-value">{value}</div><p>{caption}</p></Card>
      </Link>)}
    </div>
    <Card className="overview-panel">
      <div className="panel-title"><div><CardTitle>Projects</CardTitle><p>Connected applications</p></div><Link href="/projects">View all projects <ArrowRight size={15} /></Link></div>
      {loading ? <p className="panel-empty">Loading projects…</p> : !projects.length ?
        <div className="panel-empty"><FolderGit2 size={22} /><p>No projects yet. Add your first application to begin.</p><Link href="/projects/new">Create project →</Link></div> :
        <div className="table-scroll"><table className="overview-table"><thead><tr><th>Project</th><th>Environment</th><th>Tests</th><th>Latest run</th></tr></thead>
          <tbody>{projects.slice(0, 8).map((p, index) => {
            const latest = runs.find(r => r.projectId === p.id);
            return <tr key={p.id}><td><Link href={`/crawler?projectId=${p.id}`} className="project-cell">
              <span className={"project-tile tile-" + index % 3}>{p.name.split(/\s+/).slice(0,2).map(w => w[0]).join("").toUpperCase()}</span>
              <span><strong>{p.name}</strong><small>{p.baseUrl}</small></span></Link></td>
              <td>{p.environments?.find(e => e.isDefault)?.name ?? "—"}</td><td>{p.testCount ?? 0}</td>
              <td><span className={"run-pill " + (latest?.status === "passed" ? "passed" : latest?.status === "failed" ? "failed" : "")}>{latest?.status.replace("_", " ") ?? "No runs"}</span></td></tr>;
          })}</tbody></table></div>}
    </Card>
    <div className="overview-bottom">
      <Card className="overview-panel"><div className="panel-title"><div><CardTitle>Run activity</CardTitle><p>Completed runs · last 7 days</p></div></div>
        <CardContent className="chart-content"><div className="chart-grid">{days.map(day => <div className="chart-column" key={day.key}>
          <span className="chart-count">{day.count}</span><div className="chart-bar" style={{ height: Math.max(3, day.count / maximum * 96) + "px" }} /><small>{day.label}</small>
        </div>)}</div></CardContent>
      </Card>
      <Card className="overview-panel"><div className="panel-title"><div><CardTitle>Recent activity</CardTitle><p>Latest test runs</p></div><Link href="/runs">View runs <ArrowRight size={15} /></Link></div>
        {activityLoading ? <p className="panel-empty">Loading activity…</p> : !runs.length ? <p className="panel-empty">Run a test suite to see activity here.</p> :
          runs.slice(0, 4).map(run => <Link href={`/runs/${run.id}?projectId=${run.projectId}`} className="activity-row" key={run.id}>
            <span className={"metric-icon " + (run.status === "passed" ? "green" : "violet")}><Layers size={16} /></span>
            <span><strong>{projects.find(p => p.id === run.projectId)?.name ?? "Project"}</strong><small>{run.status.replace("_"," ")} · {new Date(run.createdAt).toLocaleDateString()}</small></span>
          </Link>)}
      </Card>
    </div>
  </div>;
}
