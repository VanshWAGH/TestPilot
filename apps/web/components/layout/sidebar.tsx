"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, FolderGit2, Layers, PlayCircle, Bug, Sparkles, CalendarClock, Compass, ShieldCheck, Settings, PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export const navigation = [
  { name: "Overview", href: "/", icon: Activity, group: "Workspace" },
  { name: "Projects", href: "/projects", icon: FolderGit2, group: "Workspace" },
  { name: "Crawler & routes", href: "/crawler", icon: Compass, group: "Workspace" },
  { name: "Scenarios", href: "/scenarios", icon: Layers, group: "Workspace" },
  { name: "Test runs", href: "/runs", icon: PlayCircle, group: "Workspace" },
  { name: "Defects", href: "/defects", icon: Bug, group: "Workspace" },
  { name: "Self-healing", href: "/healing", icon: Sparkles, group: "Automation" },
  { name: "Schedules", href: "/schedules", icon: CalendarClock, group: "Automation" },
  { name: "Audit trail", href: "/audit", icon: ShieldCheck, group: "Automation" },
  { name: "Settings", href: "/settings", icon: Settings, group: "Automation" },
];

export function Sidebar() {
  const pathname = usePathname();
  return <aside className="workspace-sidebar hidden md:flex">
    <Link href="/" className="workspace-brand"><span className="brand-mark"><Sparkles size={22} /></span>TestPilot</Link>
    <div className="workspace-identity"><span className="workspace-avatar"><PanelLeft size={18} /></span>
      <div><strong>Quality workspace</strong><small>Team workspace</small></div>
    </div>
    <nav aria-label="Main navigation" className="workspace-nav">
      {["Workspace", "Automation"].map(group => <div key={group} className="nav-group">
        <p className="nav-heading">{group}</p>
        {navigation.filter(item => item.group === group).map(({ name, href, icon: Icon }) => {
          const active = pathname === href || (href !== "/" && pathname.startsWith(href + "/"));
          return <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("workspace-nav-link", active && "is-active")}><Icon size={18} />{name}</Link>;
        })}
      </div>)}
    </nav>
    <div className="sidebar-footer"><span className="footer-mark"><Sparkles size={16} /></span><div><strong>TestPilot</strong><small>Quality platform</small></div></div>
  </aside>;
}
