import type { Metadata } from "next";
import { ProjectsWorkspace } from "@/components/projects/projects-workspace";

export const metadata: Metadata = { title: "Projects | TestPilot" };
export default function ProjectsPage() { return <ProjectsWorkspace />; }
