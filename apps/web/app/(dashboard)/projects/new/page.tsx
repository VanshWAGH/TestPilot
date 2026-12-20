import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ProjectWizard } from "@/components/projects/wizard/project-wizard";

export const metadata: Metadata = { title: "New project | TestPilot QA" };

export default function NewProjectPage() {
  return <div className="space-y-6">
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link href="/projects">Projects</Link><ChevronRight size={14} /><span>New project</span>
      </div>
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Create a project</h1>
      <p className="text-sm text-muted-foreground">Set up your application, repositories, and test preferences.</p>
    </div>
    <ProjectWizard />
  </div>;
}
