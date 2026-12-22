import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Sidebar } from "@/components/layout/sidebar";
import { WorkspaceOverview } from "@/components/workspace/workspace-overview";
import { ProjectWizard } from "@/components/projects/wizard/project-wizard";
import { ProjectsWorkspace } from "@/components/projects/projects-workspace";
import { WorkspaceView } from "@/components/workspace/workspace-view";
import { CrawlerDashboard } from "@/components/crawler/crawler-dashboard";
import { RunDetailView } from "@/components/runs/run-detail";
import { AutomationSetupDialog } from "@/components/scenarios/automation-setup-dialog";
import { Toaster } from "sonner";
const path = window.location.pathname;
const id = new URLSearchParams(window.location.search).get("projectId");
const views: Record<string, React.ReactNode> = {
  "/publish-setup": <AutomationSetupDialog projectId="11111111-1111-4111-8111-111111111111" projectName="Storefront QA" open={true} onOpenChange={() => {}} />,
  "/": <WorkspaceOverview />, "/projects": <ProjectsWorkspace />,
  "/projects/new": <div className="space-y-6"><h1 className="text-3xl font-bold">Create a project</h1><ProjectWizard /></div>,
  "/crawler": <CrawlerDashboard projectId={id} />,
  "/runs/run-1": <RunDetailView runId="run-1" />,
  "/runs": <WorkspaceView view="runs" />, "/scenarios": <WorkspaceView view="scenarios" />,
  "/defects": <WorkspaceView view="defects" />, "/healing": <WorkspaceView view="healing" />,
  "/schedules": <WorkspaceView view="schedules" />, "/settings": <WorkspaceView view="settings" />,
};
createRoot(document.getElementById("root")!).render(<div className="workspace-shell"><Sidebar />
  <div className="workspace-main"><header className="workspace-header"><strong>Workspace / {path}</strong><span>Isolated preview</span></header>
  <main className="workspace-content"><Suspense fallback="Loading">{views[path] ?? "Page unavailable"}</Suspense></main></div><Toaster /></div>);
