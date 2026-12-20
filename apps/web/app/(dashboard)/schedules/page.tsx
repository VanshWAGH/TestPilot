import type { Metadata } from "next";
import { WorkspaceView } from "@/components/workspace/workspace-view";

export const metadata: Metadata = { title: "Schedules | TestPilot" };

export default function Page() {
  return <WorkspaceView view="schedules" />;
}
