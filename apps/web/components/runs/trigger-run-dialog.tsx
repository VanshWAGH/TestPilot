"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Zap, Loader2, AlertCircle, PlayCircle, Globe, Copy, RefreshCw, CheckCircle2 } from "lucide-react";
import type { ProjectOption } from "./types";

interface TriggerRunDialogProps {
  project: ProjectOption;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTriggered: () => void;
}

interface RunnerCheckResult {
  loading: boolean;
  error?: string;
  online?: boolean;
  ready?: boolean;
  busy?: boolean;
  runners?: Array<{ name: string; os: string; status: string; busy: boolean; labels: string[] }>;
}

export function TriggerRunDialog({
  project,
  open,
  onOpenChange,
  onTriggered,
}: TriggerRunDialogProps) {
  const [testTags, setTestTags] = useState("");
  const [browser, setBrowser] = useState("chromium");
  const [runner, setRunner] = useState("github-hosted");
  const [environmentId, setEnvironmentId] = useState(
    project.environments?.find((e) => e.isDefault)?.id ||
      project.environments?.[0]?.id ||
      ""
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workflowUpdateNeeded, setWorkflowUpdateNeeded] = useState(false);
  const [runnerCheck, setRunnerCheck] = useState<RunnerCheckResult>({ loading: false });
  const [runnerPlatform, setRunnerPlatform] = useState("windows-x64");
  const [runnerCommand, setRunnerCommand] = useState("");
  const [runnerCommandExpiresAt, setRunnerCommandExpiresAt] = useState("");
  const [runnerSetupLoading, setRunnerSetupLoading] = useState(false);
  const [runnerCommandCopied, setRunnerCommandCopied] = useState(false);

  const checkRunner = useCallback(async (): Promise<RunnerCheckResult | null> => {
    setRunnerCheck({ loading: true });
    try {
      const response = await fetch(`/api/runs/projects/${project.id}/runners/self-hosted`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || `Runner check failed (${response.status})`);
      const result: RunnerCheckResult = { loading: false, online: Boolean(data.online), ready: Boolean(data.ready), busy: Boolean(data.busy), runners: data.runners || [] };
      setRunnerCheck(result);
      return result;
    } catch (cause: any) {
      const result: RunnerCheckResult = { loading: false, error: cause?.message || "Could not check this repository’s runners." };
      setRunnerCheck(result);
      return result;
    }
  }, [project.id]);

  // Once a setup command has been generated, reflect runner registration
  // automatically while the user follows the instructions in their terminal.
  useEffect(() => {
    if (!open || runner !== "self-hosted" || !runnerCommand || runnerCheck.ready) return;
    const timer = window.setInterval(() => { void checkRunner(); }, 10000);
    return () => window.clearInterval(timer);
  }, [open, runner, runnerCommand, runnerCheck.ready, checkRunner]);

  const setupRunner = async () => {
    setRunnerSetupLoading(true);
    setRunnerCommand("");
    try {
      const response = await fetch(`/api/runs/projects/${project.id}/runners/self-hosted/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: runnerPlatform }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || `Runner setup failed (${response.status})`);
      setRunnerCommand(data.command || "");
      setRunnerCommandExpiresAt(data.expiresAt || "");
      setRunnerCommandCopied(false);
      await checkRunner();
    } catch (cause: any) {
      setRunnerCheck((state) => ({ ...state, error: cause?.message || "Could not prepare runner setup." }));
    } finally {
      setRunnerSetupLoading(false);
    }
  };

  const handleTrigger = async () => {
    setIsSubmitting(true);
    setError(null);
    setWorkflowUpdateNeeded(false);

    try {
      if (runner === "self-hosted") {
        const readiness = await checkRunner();
        if (!readiness?.ready) {
          throw new Error(readiness?.error || (readiness?.busy
            ? "The target-access runner is online but busy. Wait for it to become idle, then dispatch again."
            : "No idle target-access runner is connected yet. Set up this machine, keep its runner window open, then check readiness again."));
        }
      }
      const payload: Record<string, any> = {
        triggerType: "manual",
        browser,
        runner,
      };

      if (environmentId) {
        payload.environmentId = environmentId;
      }
      if (testTags.trim()) {
        payload.testTags = testTags.trim();
      }

      const res = await fetch(`/api/runs/projects/${project.id}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || data.error || `Trigger failed (${res.status})`);
      }

      onOpenChange(false);
      onTriggered();
      toast.success("Run dispatched 🚀", {
        description:
          "GitHub Actions workflow triggered. The dashboard will update automatically.",
      });
    } catch (err: any) {
      const message = err.message || "Failed to trigger test run.";
      setError(message);
      setWorkflowUpdateNeeded(/does not declare the runner input|outdated.*runner input|unexpected inputs provided.*runner/i.test(message));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setRunnerCommand("");
      setRunnerCommandExpiresAt("");
      setRunnerCommandCopied(false);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto bg-card border-border text-foreground">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center text-primary">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                Trigger Test Run
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Dispatch Playwright tests via GitHub Actions for{" "}
                <span className="font-semibold text-foreground">{project.name}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="text-xs space-y-2">
                <p>{error}</p>
                {workflowUpdateNeeded && (
                  <a
                    href={`/scenarios?projectId=${encodeURIComponent(project.id)}&setupWorkflow=1`}
                    className="inline-flex rounded-md border border-rose-400/40 px-2.5 py-1.5 font-medium text-rose-300 underline underline-offset-2 hover:bg-rose-500/10"
                  >
                    Update test workflow
                  </a>
                )}
                {/reconnect github/i.test(error) && (
                  <a href="/api/auth/github" className="inline-flex rounded-md border border-rose-400/40 px-2.5 py-1.5 font-medium text-rose-300 underline underline-offset-2 hover:bg-rose-500/10">
                    Reconnect GitHub
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Environment selection */}
          {project.environments && project.environments.length > 0 && (
            <div className="space-y-1.5">
              <label className="font-medium text-foreground flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-muted-foreground" />
                Target Environment
              </label>
              <select
                value={environmentId}
                onChange={(e) => setEnvironmentId(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-secondary/30 px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {project.environments.map((env) => (
                  <option key={env.id} value={env.id} className="bg-card text-foreground">
                    {env.name} {env.isDefault ? "(Default)" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Browser selection */}
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Browser Engine</label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: "chromium", label: "Chromium" },
                { id: "firefox", label: "Firefox" },
                { id: "webkit", label: "WebKit" },
                { id: "all", label: "All" },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBrowser(b.id)}
                  className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                    browser === b.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-secondary/30 border-border/80 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {/* Runner selection */}
          <div className="space-y-1.5">
            <label className="font-medium text-foreground" htmlFor="workflow-runner">Workflow runner</label>
            <select
              id="workflow-runner"
              value={runner}
              onChange={(e) => {
                setRunner(e.target.value);
                setRunnerCommand("");
                if (e.target.value === "self-hosted") void checkRunner();
              }}
              className="w-full h-9 rounded-lg border border-input bg-secondary/30 px-3 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="github-hosted" className="bg-card text-foreground">GitHub-hosted (ubuntu-latest)</option>
              <option value="self-hosted" className="bg-card text-foreground">Self-hosted (target-access runner)</option>
            </select>
            <p className="text-[11px] text-muted-foreground">
              If GitHub-hosted access is blocked, register a trusted runner on the network where local Playwright can open the target, assign it the <code>testpilot-target</code> label, and keep it online.
            </p>
            {runner === "self-hosted" && project.githubTestRepo && (
              <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-foreground">Runner readiness</p>
                  <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => void checkRunner()} disabled={runnerCheck.loading}>
                    <RefreshCw className={`h-3 w-3 ${runnerCheck.loading ? "animate-spin" : ""}`} /> Check
                  </Button>
                </div>
                {runnerCheck.loading && <p className="text-[11px] text-muted-foreground">Checking GitHub for an online runner with the required labels…</p>}
                {!runnerCheck.loading && runnerCheck.ready && <p className="flex items-center gap-1.5 text-[11px] text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />An online, idle target-access runner is ready.</p>}
                {!runnerCheck.loading && runnerCheck.online && runnerCheck.busy && <p className="text-[11px] text-amber-600">The target-access runner is online but busy. Wait for it to become idle before dispatching, so the run does not sit queued.</p>}
                {!runnerCheck.loading && runnerCheck.online === false && !runnerCheck.error && <p className="text-[11px] text-amber-600">No online runner with both required labels was found. Dispatch is disabled to prevent a job waiting in GitHub indefinitely. Set one up below, keep it running, then check again.</p>}
                {runnerCheck.error && <div role="alert" className="space-y-1 text-[11px] text-rose-500"><p>{runnerCheck.error}</p>{/reconnect github/i.test(runnerCheck.error) && <a href="/api/auth/github" className="inline-block font-medium underline underline-offset-2">Reconnect GitHub</a>}</div>}
                {runnerCheck.runners?.map((item) => (
                  <p key={item.name} className="break-words text-[11px] text-muted-foreground">
                    {item.name}: {item.status}{item.busy ? " · busy" : " · idle"} · labels: {item.labels.join(", ") || "none"}
                  </p>
                ))}
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <select aria-label="Runner operating system" value={runnerPlatform} onChange={(event) => { setRunnerPlatform(event.target.value); setRunnerCommand(""); }} className="h-8 rounded-md border border-input bg-background px-2 text-[11px] text-foreground">
                    <option value="windows-x64">Windows x64</option>
                    <option value="linux-x64">Linux x64</option>
                    <option value="macos-x64">macOS Intel</option>
                    <option value="macos-arm64">macOS Apple silicon</option>
                  </select>
                  <Button type="button" size="sm" className="h-8 text-[11px]" onClick={() => void setupRunner()} disabled={runnerSetupLoading}>
                    {runnerSetupLoading ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} Set up this machine
                  </Button>
                </div>
                {runnerCommand && <div className="space-y-1.5">
                  <p className="text-[11px] text-muted-foreground">Copy into {runnerPlatform.startsWith("windows-") ? "PowerShell" : "a terminal"}. It downloads and registers the runner with the required label, then keeps it running in this window{runnerCommandExpiresAt ? ` (setup token expires ${new Date(runnerCommandExpiresAt).toLocaleTimeString()})` : ""}.</p>
                  <textarea aria-label="Runner setup command" readOnly value={runnerCommand} className="h-24 w-full resize-y rounded-md border border-input bg-background p-2 font-mono text-[10px] text-foreground" />
                  <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-[11px]" onClick={async () => { try { await navigator.clipboard.writeText(runnerCommand); setRunnerCommandCopied(true); } catch { toast.error("Clipboard access was blocked", { description: "Select and copy the runner command from the text box." }); } }}>
                    <Copy className="h-3 w-3" /> {runnerCommandCopied ? "Copied" : "Copy setup command"}
                  </Button>
                </div>}
                <p className="text-[10px] text-muted-foreground">The command contains a short-lived GitHub registration token. Run it only on a trusted machine and keep this repository’s workflow trusted. To reach the site, choose a machine/network where local Playwright can already open the URL.</p>
                <a href={`https://github.com/${project.githubTestRepo}/settings/actions/runners`} target="_blank" rel="noreferrer" className="inline-block text-[11px] font-medium text-primary underline underline-offset-2">Open GitHub runner settings</a>
              </div>
            )}
          </div>

          {/* Test tags filter */}
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">
              Tag / Grep Filter <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <Input
              value={testTags}
              onChange={(e) => setTestTags(e.target.value)}
              placeholder="e.g. @smoke, @critical, @auth"
              className="text-xs h-9 bg-secondary/30"
            />
            <p className="text-[11px] text-muted-foreground">
              Filters test execution by Playwright annotations. Leave empty to run full regression.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleTrigger}
            disabled={isSubmitting || (runner === "self-hosted" && (runnerCheck.loading || !runnerCheck.ready))}
            className="gap-1.5"
          >
            {isSubmitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <PlayCircle className="w-3.5 h-3.5" />
            )}
            <span>{runner === "self-hosted" && !runnerCheck.ready ? "Runner not ready" : "Dispatch Run"}</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

