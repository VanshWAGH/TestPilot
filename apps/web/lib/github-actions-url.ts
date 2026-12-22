/** Build links to the repository's Actions page or a specific workflow run. */
export function githubActionsUrl(repository: unknown, runId?: unknown): string | null {
  if (typeof repository !== "string") return null;
  const repo = repository.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\.git\/?$/i, "").replace(/\/$/, "");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ||
      repo.split("/").some(part => part === "." || part === "..")) return null;
  const base = "https://github.com/" + repo + "/actions";
  return typeof runId === "string" && /^\d+$/.test(runId) ? base + "/runs/" + runId : base;
}
