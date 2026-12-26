"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { WorkspaceProject } from "./workspace-view";

type Snapshot = { projects: WorkspaceProject[]; loading: boolean; error: string | null };
const initial: Snapshot = { projects: [], loading: true, error: null };
let snapshot = initial;
let pending: Promise<void> | null = null;
let controller: AbortController | null = null;
let updatedAt = 0;
const listeners = new Set<() => void>();
const TTL = 45_000;

function publish(next: Snapshot) {
  snapshot = next;
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function load() {
  if (pending) return pending;
  if (updatedAt && Date.now() - updatedAt < TTL) return Promise.resolve();
  const request = new AbortController();
  controller = request;
  const task = (async () => {
    try {
      const collected: WorkspaceProject[] = [];
      let page = 1;
      let more = true;
      while (more) {
        const response = await fetch(`/api/projects?limit=100&page=${page}`, { cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error(`Could not load projects (HTTP ${response.status}). Please try again.`);
        const body = await response.json();
        const list = Array.isArray(body) ? body : body.data;
        if (!Array.isArray(list)) throw new Error("The project response could not be read.");
        if (request.signal.aborted) return;
        collected.push(...list);
        // Publish each page immediately while the remaining pages load.
        publish({ projects: [...collected], loading: false, error: null });
        more = Boolean(body.meta?.hasNextPage) && list.length > 0;
        page++;
      }
      updatedAt = Date.now();
    } catch (error) {
      if (!request.signal.aborted) publish({
        projects: snapshot.projects, loading: false,
        error: error instanceof Error ? error.message : "Could not load projects.",
      });
    } finally {
      if (controller === request) { pending = null; controller = null; }
    }
  })();
  pending = task;
  return task;
}
export function refreshWorkspaceProjects() {
  updatedAt = 0;
  controller?.abort();
  controller = null;
  pending = null;
  void load();
}
export function clearWorkspaceProjects() {
  controller?.abort();
  controller = null;
  pending = null;
  updatedAt = 0;
  publish(initial);
}
export function useCachedWorkspaceProjects() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => initial);
  useEffect(() => { void load(); }, []);
  return { ...state, refresh: refreshWorkspaceProjects };
}
