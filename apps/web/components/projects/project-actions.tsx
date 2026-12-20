"use client";

import { useState } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ProjectCardData } from "./project-card";

export function ProjectActions({ project, onChange }: { project: ProjectCardData; onChange?: () => void }) {
  const [action, setAction] = useState<"edit" | "delete" | null>(null);
  const [name, setName] = useState(project.name);
  const [url, setUrl] = useState(project.baseUrl);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: action === "delete" ? "DELETE" : "PUT",
        ...(action === "edit" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, baseUrl: url }) } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || "Project update failed");
      toast.success(action === "delete" ? "Project deleted" : "Project updated");
      setAction(null);
      onChange?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Project update failed");
    } finally { setBusy(false); }
  }
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger aria-label="Project actions" className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-secondary">
        <MoreHorizontal className="h-4 w-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => { setName(project.name); setUrl(project.baseUrl); setAction("edit"); }}><Pencil className="mr-2 h-4 w-4" /> Edit project</DropdownMenuItem>
        <DropdownMenuItem className="text-destructive" onClick={() => setAction("delete")}><Trash2 className="mr-2 h-4 w-4" /> Delete project</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={action !== null} onOpenChange={(open) => { if (!open && !busy) setAction(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action === "delete" ? "Delete project?" : "Edit project"}</DialogTitle>
          <DialogDescription>{action === "delete" ? `This permanently deletes ${project.name} and its associated data.` : "Update the project name and target URL."}</DialogDescription>
        </DialogHeader>
        {action === "edit" && <form id={`edit-${project.id}`} className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="space-y-1"><Label htmlFor="project-name">Name</Label><Input id="project-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} /></div>
          <div className="space-y-1"><Label htmlFor="project-url">Target URL</Label><Input id="project-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required /></div>
        </form>}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setAction(null)}>Cancel</Button>
          {action === "edit" ? <Button type="submit" form={`edit-${project.id}`} disabled={busy}>Save changes</Button>
            : <Button variant="destructive" disabled={busy} onClick={() => void submit()}>Delete project</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
