"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Github, GitPullRequest, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SetupFile } from "@/lib/setup-bundle";

interface Repository { fullName: string; defaultBranch: string; private: boolean }
interface Change { path: string; state: "new" | "unchanged" | "different" }
interface Preview { baseSha: string; changes: Change[] }

export function PublishSetupPanel({ projectId, files }: { projectId: string; files: SetupFile[] }) {
  const [repos, setRepos] = useState<Repository[]>([]);
  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("main");
  const [manual, setManual] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [pr, setPr] = useState<{ pullRequestUrl: string; number: number; repository: string; linked?: boolean } | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [connected, setConnected] = useState(false);
  const endpoint = "/api/github/projects/" + projectId + "/github/setup/";
  const [prState, setPrState] = useState<"open" | "merged" | "closed" | "unknown">("unknown");
  useEffect(() => {
    if (!pr || pr.linked === false) return;
    let active = true;
    let timer: ReturnType<typeof setInterval>;
    const checkStatus = async () => {
      try {
        const response = await fetch(endpoint + "status", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repository: pr.repository, number: pr.number }) });
        if (!response.ok) throw new Error("Status unavailable");
        const data = await response.json();
        if (!active) return;
        if (["open", "merged", "closed"].includes(data.state)) {
          setPrState(data.state);
          if (data.state !== "open") clearInterval(timer);
        }
      } catch { if (active) setPrState("unknown"); }
    };
    timer = setInterval(() => void checkStatus(), 15000);
    void checkStatus();
    return () => { active = false; clearInterval(timer); };
  }, [pr, endpoint]);


  const request = useCallback(async (path: string, body?: unknown) => {
    const response = await fetch(endpoint + path, body === undefined
      ? { cache: "no-store" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof data.message === "string" ? data.message : data.error || "GitHub request failed. Please retry.");
    return data;
  }, [endpoint]);

  const loadRepos = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await request("repositories");
      setRepos(data.repositories || []); setTruncated(!!data.truncated);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load repositories."); }
    finally { setLoading(false); }
  }, [request]);

  useEffect(() => { void loadRepos(); }, [loadRepos]);

  function reset() { setPreview(null); setReviewed(false); setPr(null); setConnected(false); setPrState("unknown"); setError(""); }
  async function check() {
    setBusy(true); reset();
    try { setPreview(await request("preview", { repository: repository.trim(), branch: branch.trim(), files })); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not preview changes."); }
    finally { setBusy(false); }
  }
  async function publish() {
    if (!preview || !reviewed) return;
    setBusy(true); setError("");
    try {
      const result = await request("publish", { repository: repository.trim(), branch: branch.trim(), files,
        baseSha: preview.baseSha, reviewedPaths: preview.changes.filter(c => c.state === "different").map(c => c.path) });
      if (result.connected) setConnected(true);
      else setPr(result);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not publish changes."); }
    finally { setBusy(false); }
  }
  const changed = preview?.changes.filter(c => c.state !== "unchanged") || [];
  const different = changed.filter(c => c.state === "different");
  const validRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository.trim());

  return <section className="space-y-3 rounded-lg border border-border p-4">
    <div className="flex items-center gap-2 font-semibold"><Github className="h-4 w-4" /> Publish to GitHub</div>
    <p className="text-sm text-muted-foreground">Choose a repository you can write to. TestPilot creates a branch and pull request for your review.</p>
    {error && <div role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-600">{error}
      <p className="mt-1">If access has expired, sign out and sign in with GitHub again. Check repository and workflow permissions if GitHub denies access.</p>
      {/sign in|session|workflow permission/i.test(error) && <button type="button" className="mt-2 font-medium underline"
        onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/api/auth/github"; }}>
        Sign in with GitHub again
      </button>}
    </div>}
    {connected ? <div role="status" className="space-y-2 rounded-md bg-emerald-500/10 p-3 text-sm">
      <p>Repository connected. The proposed files already match the base branch.</p>
      <a className="font-medium text-primary underline" href={"/runs?projectId=" + encodeURIComponent(projectId) + "&trigger=1"}>Open test run dialog</a>
    </div> : pr ? <div role="status" className="space-y-2 rounded-md bg-emerald-500/10 p-3 text-sm">
      <p>Pull request #{pr.number} created in {pr.repository}.</p>
      <a className="inline-flex items-center gap-1 font-medium text-primary underline" href={pr.pullRequestUrl} target="_blank" rel="noreferrer">Review pull request <ExternalLink className="h-3 w-3" /></a>
      {pr.linked === false && <p className="text-amber-600">The pull request was created, but the project connection could not be saved. Connect the repository in Settings.</p>}
      {prState === "merged" && <div className="space-y-2">
        <p className="text-emerald-600">Merged. Your workflow is ready to run.</p>
        <a className="font-medium text-primary underline" href={"/runs?projectId=" + encodeURIComponent(projectId) + "&trigger=1"}>Open test run dialog</a>
      </div>}
      {prState === "closed" && <p className="text-amber-600">This pull request was closed without merging. Reopen it on GitHub or return to setup.</p>}
      {prState === "open" && <p className="text-muted-foreground">Awaiting merge. TestPilot checks the pull request status automatically.</p>}
      {prState === "unknown" && <p className="text-muted-foreground">Checking merge status. You can also review and merge on GitHub.</p>}
    </div> : <>
      {loading && <p role="status" className="text-sm text-muted-foreground">Loading repositories…</p>}
      {!loading && !manual && <label className="block space-y-1 text-sm"><span>GitHub repository</span>
        <select value={repository} disabled={busy} className="block w-full rounded-md border bg-background px-3 py-2"
          onChange={e => { const name = e.target.value; setRepository(name); setBranch(repos.find(r => r.fullName === name)?.defaultBranch || "main"); reset(); }}>
          <option value="">Select a repository</option>
          {repos.map(r => <option key={r.fullName} value={r.fullName}>{r.fullName}{r.private ? " · private" : ""}</option>)}
        </select></label>}
      {manual && <label className="block space-y-1 text-sm"><span>Repository owner/name</span>
        <input value={repository} disabled={busy} placeholder="owner/repository" className="block w-full rounded-md border bg-background px-3 py-2"
          onChange={e => { setRepository(e.target.value); reset(); }} /></label>}
      <div className="flex flex-wrap gap-3 text-xs">
        <button type="button" className="text-primary underline" disabled={busy} onClick={() => { setManual(!manual); setRepository(""); reset(); }}>
          {manual ? "Choose from list" : "Enter repository manually"}</button>
        <button type="button" className="inline-flex items-center gap-1 text-primary underline" disabled={loading || busy} onClick={() => void loadRepos()}>
          <RefreshCw className="h-3 w-3" /> Refresh repositories</button>
      </div>
      {!loading && !repos.length && <p className="text-sm text-muted-foreground">No writable repositories were found. Check your GitHub access or enter a repository to verify it.</p>}
      {truncated && <p className="text-sm text-muted-foreground">The list is limited to 500 repositories. Enter a name to check another repository.</p>}
      <label className="block space-y-1 text-sm"><span>Base branch</span>
        <input value={branch} disabled={busy} className="block w-full rounded-md border bg-background px-3 py-2"
          onChange={e => { setBranch(e.target.value); reset(); }} /></label>
      <Button variant="outline" disabled={busy || loading || !validRepo || !branch.trim()} onClick={() => void check()}>{busy ? "Working…" : "Preview GitHub changes"}</Button>
      {preview && <div className="space-y-3 rounded-md border p-3 text-sm">
        <p className="font-medium">{changed.length} changes · {different.length} existing files will be replaced</p>
        <ul className="max-h-40 space-y-1 overflow-auto font-mono text-xs">
          {preview.changes.map(c => <li key={c.path} className="break-all">{c.state} · {c.state === "different"
            ? <a className="text-primary underline" target="_blank" rel="noreferrer"
                href={"https://github.com/" + repository.trim() + "/blob/" + encodeURIComponent(branch.trim()) + "/" + c.path.split("/").map(encodeURIComponent).join("/")}>{c.path}</a>
            : c.path}</li>)}
        </ul>
        {different.length > 0 && <p className="text-amber-600">Review existing files in GitHub and the proposed files in the preview step before replacing them.</p>}
        <label className="flex items-start gap-2"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
          I reviewed the proposed changes, including any replacements.</label>
        <Button disabled={busy || !reviewed} onClick={() => void publish()}><GitPullRequest className="mr-2 h-4 w-4" /> {changed.length ? "Create pull request" : "Connect repository"}</Button>
        {!changed.length && <p className="text-muted-foreground">The repository already contains these files.</p>}
      </div>}
    </>}
  </section>;
}
