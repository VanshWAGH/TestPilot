"use client";
import { clearRememberedWorkspaceProject } from "@/components/workspace/project-selection";
import { clearWorkspaceProjects } from "@/components/workspace/project-cache";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, LogOut, Menu, Sparkles, User } from "lucide-react";
import { navigation } from "./sidebar";

interface HeaderUser {
  id: string;
  login?: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export function Header() {
  const path = usePathname();
  const router = useRouter();
  const current = navigation.find(
    (item) =>
      item.href === path ||
      (item.href !== "/" && path.startsWith(item.href + "/")),
  );

  const [user, setUser] = useState<HeaderUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (active) setUser(data?.user || null);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    clearRememberedWorkspaceProject();
    clearWorkspaceProjects();
    setUser(null);
    router.push("/sign-in");
    router.refresh();
  };

  return (
    <header className="workspace-header">
      <div className="flex items-center gap-3">
        <details className="relative md:hidden">
          <summary className="workspace-menu" aria-label="Open navigation">
            <Menu size={20} />
            <Sparkles size={16} /> TestPilot
          </summary>
          <nav className="absolute left-0 top-full mt-2 w-56 rounded-xl border bg-popover p-2 shadow-lg">
            {navigation.map(({ name, href, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={(event) =>
                  event.currentTarget.closest("details")?.removeAttribute("open")
                }
                className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-secondary"
              >
                <Icon size={17} />
                {name}
              </Link>
            ))}
          </nav>
        </details>
        <div className="workspace-crumb">
          <span>Workspace</span>
          <ChevronRight size={15} />
          <strong>
            {path === "/projects/new"
              ? "New project"
              : current?.name ?? "Details"}
          </strong>
        </div>
      </div>

      {loading ? (
        <div className="h-8 w-8 rounded-full bg-secondary animate-pulse" />
      ) : user ? (
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1 text-xs">
            {user.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.avatarUrl}
                alt={user.name}
                className="h-5 w-5 rounded-full object-cover"
              />
            ) : (
              <User className="h-4 w-4 text-muted-foreground" />
            )}
            <span className="font-medium text-foreground max-w-[140px] truncate">
              {user.login ? `@${user.login}` : user.name}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Link href="/sign-in" className="header-signin">
            Sign in
          </Link>
          <Link href="/sign-up" className="header-signup">
            Sign up
          </Link>
        </div>
      )}
    </header>
  );
}
