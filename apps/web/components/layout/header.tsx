"use client";

import { Suspense } from "react";
import { Show, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, Sparkles } from "lucide-react";
import { navigation } from "./sidebar";

export function Header() {
  const path = usePathname();
  const current = navigation.find(item => item.href === path || (item.href !== "/" && path.startsWith(item.href + "/")));
  return <header className="workspace-header">
    <div className="flex items-center gap-3">
      <details className="relative md:hidden">
        <summary className="workspace-menu" aria-label="Open navigation"><Menu size={20} /><Sparkles size={16} /> TestPilot</summary>
        <nav className="absolute left-0 top-full mt-2 w-56 rounded-xl border bg-popover p-2 shadow-lg">
          {navigation.map(({ name, href, icon: Icon }) => <Link key={href} href={href} onClick={event => event.currentTarget.closest("details")?.removeAttribute("open")} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-secondary"><Icon size={17} />{name}</Link>)}
        </nav>
      </details>
      <div className="workspace-crumb"><span>Workspace</span><ChevronRight size={15} /><strong>{path === "/projects/new" ? "New project" : current?.name ?? "Details"}</strong></div>
    </div>
    <Suspense fallback={<div className="h-8 w-8 rounded-full bg-secondary animate-pulse" />}>
      <Show when="signed-out"><div className="flex items-center gap-2">
        <Link href="/sign-in" className="header-signin">Sign in</Link><Link href="/sign-up" className="header-signup">Sign up</Link>
      </div></Show>
      <Show when="signed-in"><UserButton /></Show>
    </Suspense>
  </header>;
}
