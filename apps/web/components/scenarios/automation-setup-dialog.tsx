"use client";

import { PublishSetupPanel } from "./publish-setup-panel";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FolderOpen, RefreshCw, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildSetupBundle, compareSetupFile, type SuiteBundle, type SetupOptions } from "@/lib/setup-bundle";
import { createSetupZip } from "@/lib/setup-zip";

interface Validation {
  isValid: boolean;
  totalTests: number;
  summary: string;
  diagnostics?: Array<{ file: string; message: string; line?: number; severity: string }>;
}

export function AutomationSetupDialog({ projectId, projectName, open, onOpenChange }: {
  projectId: string; projectName: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const [bundle, setBundle] = useState<SuiteBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [existing, setExisting] = useState<Map<string, string> | undefined>();
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [targetUrl, setTargetUrl] = useState("");
  const [browser, setBrowser] = useState<NonNullable<SetupOptions["browser"]>>("chromium");
  const built = useMemo(() => bundle ? buildSetupBundle(bundle, { baseUrl: targetUrl, browser }) : { files: [], issues: [] }, [bundle, targetUrl, browser]);
  const selectedFile = built.files.find(f => f.path === selected) || built.files[0];
  const differences = built.files.filter(f => compareSetupFile(f, existing) === "different").length;

  const load = useCallback(async () => {
    setLoading(true); setError(""); setValidation(null); setReviewed(false); setExisting(undefined);
    try {
      const res = await fetch("/api/scenarios/projects/" + projectId + "/suite-bundle", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load the suite bundle. Try again.");
      const data = await res.json();
      setBundle(data); setSelected(""); setTargetUrl(data.baseUrl || "");
    } catch (err) {
      setBundle(null); setError(err instanceof Error ? err.message : "Could not load the bundle.");
    } finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => {
    if (open) { setStep(0); setExisting(undefined); void load(); }
  }, [open, load]);

  const generate = async () => {
    setGenerating(true); setError("");
    try {
      const res = await fetch("/api/scenarios/projects/" + projectId + "/code/generate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onlyApproved: true })
      });
      if (!res.ok) throw new Error("Test generation failed. Review your scenarios and retry.");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Generation failed."); }
    finally { setGenerating(false); }
  };

  const validate = async () => {
    setValidating(true); setError(""); setValidation(null);
    try {
      const res = await fetch("/api/scenarios/projects/" + projectId + "/setup/validate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files: built.files })
      });
      if (!res.ok) throw new Error("Validation is unavailable. Try again.");
      setValidation(await res.json());
    } catch (err) { setError(err instanceof Error ? err.message : "Validation failed."); }
    finally { setValidating(false); }
  };

  const compareFolder = async (files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    try {
      const wanted = new Set(built.files.map(f => f.path));
      const map = new Map<string, string>();
      for (const file of Array.from(files)) {
        const path = file.webkitRelativePath.split("/").slice(1).join("/");
        if (wanted.has(path)) map.set(path, await file.text());
      }
      setExisting(map); setReviewed(false);
    } catch { setError("Could not read the selected folder. Try again."); }
  };

  const download = () => {
    const url = URL.createObjectURL(createSetupZip(built.files));
    const link = document.createElement("a");
    link.href = url; link.download = "testpilot-setup.zip"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const validTarget = (() => { try { return ["http:", "https:"].includes(new URL(targetUrl).protocol); } catch { return false; } })();
  const ready = validTarget && !!validation?.isValid && validation.totalTests > 0 && built.issues.length === 0;
  const steps = ["Requirements", "Preview files", "Validate", "Export"];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[95vw] max-w-4xl flex-col overflow-y-auto sm:max-w-4xl [&>*]:shrink-0">
        <DialogHeader>
          <DialogTitle>Set up test automation</DialogTitle>
          <DialogDescription>Prepare a Playwright suite for {projectName}.</DialogDescription>
        </DialogHeader>
        <nav aria-label="Setup steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {steps.map((name, i) => <button key={name} type="button" aria-current={step === i ? "step" : undefined}
            disabled={i > step} onClick={() => setStep(i)}
            className={"rounded-md border px-3 py-2 text-left text-xs " + (step === i ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border text-muted-foreground")}>
            {i + 1}. {name}
          </button>)}
        </nav>
        {error && <div role="alert" className="rounded-md bg-red-500/10 p-3 text-sm text-red-600">{error}</div>}
        {loading ? <p role="status" className="py-8 text-sm text-muted-foreground">Loading suite files…</p> : bundle && (
          <div className="min-h-48 space-y-4">
            {step === 0 && <>
              <h3 className="font-semibold">Check your suite</h3>
              <p className="text-sm text-muted-foreground">{bundle.testFiles?.length || 0} generated test files. Review the target and default browser.</p>
              {bundle.suiteVersion && <p className="text-xs text-muted-foreground">Suite version <span className="font-mono">{bundle.suiteVersion.slice(0, 12)}</span></p>}
              <label className="block space-y-1 text-sm"><span>Target URL</span><input type="url" value={targetUrl} onChange={e => { setTargetUrl(e.target.value); setValidation(null); setReviewed(false); }} className="block w-full rounded-md border bg-background px-3 py-2" /></label>
              <label className="block space-y-1 text-sm"><span>Default workflow browser</span><select value={browser} onChange={e => { setBrowser(e.target.value as NonNullable<SetupOptions["browser"]>); setValidation(null); setReviewed(false); }} className="block w-full rounded-md border bg-background px-3 py-2"><option value="chromium">Chromium</option><option value="firefox">Firefox</option><option value="webkit">WebKit</option><option value="all">All browsers</option></select></label>
              {!validTarget && <p className="text-sm text-amber-600">Enter a valid HTTP or HTTPS target URL.</p>}
              {built.issues.map(issue => <p key={issue} className="text-sm text-amber-600">{issue}</p>)}
              <div className="flex flex-wrap gap-2">
                <Button onClick={generate} disabled={generating}>{generating ? "Generating…" : "Generate test code"}</Button>
                <Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" /> Refresh</Button>
              </div>
            </>}
            {step === 1 && <>
              <h3 className="font-semibold">Review proposed files</h3>
              <p className="text-sm text-muted-foreground">Choose your existing suite folder to compare files locally. No files are changed.</p>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <FolderOpen className="h-4 w-4" /> Compare local folder
                <input type="file" multiple {...{ webkitdirectory: "" }} className="sr-only" onChange={e => void compareFolder(e.target.files)} />
              </label>
              {existing && <p className="text-sm text-muted-foreground">{differences} differing files. Review before merging.</p>}
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <div className="max-h-72 space-y-1 overflow-auto rounded-md border p-2">
                  {built.files.map(f => <button key={f.path} type="button" onClick={() => setSelected(f.path)}
                    className={"block w-full rounded px-2 py-1.5 text-left text-xs " + (selectedFile?.path === f.path ? "bg-primary/10 text-primary" : "text-muted-foreground")}>
                    <span className="break-all">{f.path}</span> <span className="opacity-70">· {compareSetupFile(f, existing)}</span>
                  </button>)}
                </div>
                <textarea aria-label="Selected file content" readOnly value={selectedFile?.content || ""}
                  className="h-72 w-full resize-y rounded-md border bg-secondary/30 p-3 font-mono text-xs" />
              </div>
            </>}
            {step === 2 && <>
              <h3 className="font-semibold">Validate generated tests</h3>
              <p className="text-sm text-muted-foreground">These checks validate the proposed files statically. After export, GitHub Actions checks the target and literal locators in a browser before running tests. Later page states are verified by the tests.</p>
              <Button onClick={validate} disabled={validating}>{validating ? "Checking…" : "Run virtual checks"}</Button>
              {validation && <div role="status" className="space-y-2 rounded-md border p-3 text-sm">
                <p className="flex items-center gap-2 font-medium">{ready ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}{validation.summary}</p>
                {validation.diagnostics?.slice(0, 20).map((d, i) => <p key={i} className="text-muted-foreground">{d.file}{d.line ? ":" + d.line : ""} · {d.message}</p>)}
                {validation.totalTests === 0 && <p>No tests discovered. Generate or review your specs.</p>}
              </div>}
              {!validTarget && <p className="text-sm text-amber-600">Enter a valid HTTP or HTTPS target URL.</p>}
              {built.issues.map(issue => <p key={issue} className="text-sm text-amber-600">{issue}</p>)}
            </>}
            {step === 3 && <>
              <PublishSetupPanel projectId={projectId} files={built.files} />
              <h3 className="font-semibold">Download the reviewed bundle</h3>
              <p className="text-sm text-muted-foreground">The ZIP includes the generated tests, configuration, npm manifest, workflow and setup instructions. Run npm install to create the lockfile, then run the checks in TESTPILOT-SETUP.md.</p>
              {differences > 0 && <p className="text-sm text-amber-600">{differences} files differ from the selected folder. The download does not overwrite them.</p>}
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> I have reviewed the proposed files and will merge existing files carefully.</label>
              <Button disabled={!reviewed || !ready} onClick={download}><Download className="mr-2 h-4 w-4" /> Download ZIP</Button>
            </>}
          </div>
        )}
        {!loading && !bundle && <Button variant="outline" onClick={load}>Retry loading</Button>}
        <div className="flex justify-between border-t pt-3">
          <Button variant="outline" disabled={step === 0} onClick={() => setStep(s => s - 1)}>Back</Button>
          {step < 3 && <Button disabled={!bundle || loading || !validTarget || (step === 1 && built.issues.length > 0) || (step === 2 && !ready)}
            onClick={() => setStep(s => s + 1)}>Continue</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
