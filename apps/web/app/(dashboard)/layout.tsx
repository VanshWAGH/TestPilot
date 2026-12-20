import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { TooltipProvider } from "@/components/ui/tooltip";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <div className="workspace-shell">
    <TooltipProvider>
      <Sidebar />
      <div className="workspace-main"><Header /><main className="workspace-content">{children}</main></div>
    </TooltipProvider>
  </div>;
}
