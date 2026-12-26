
const key = "testpilot:last-project";
export function rememberedWorkspaceProject(): string | null {
  if (typeof window === "undefined") return null;
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}
export function rememberWorkspaceProject(id: string): string {
  if (typeof window !== "undefined" && id && id !== "all") {
    try { window.sessionStorage.setItem(key, id); } catch {}
  }
  return id;
}
export function clearRememberedWorkspaceProject() {
  if (typeof window !== "undefined") {
    try { window.sessionStorage.removeItem(key); } catch {}
  }
}
