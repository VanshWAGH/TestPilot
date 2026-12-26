"use client";

import { useState } from "react";
import { refreshWorkspaceProjects } from "@/components/workspace/project-cache";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Compass, GitBranch, Layers, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WizardFormData, WizardFormSchema } from "./types";
import { projectFieldStep, projectValidationIssues } from "./validation-feedback";

const steps = ["Application", "Repositories", "Test settings", "Review"] as const;
const types = [
  ["smoke", "Smoke", "Core application checks"],
  ["functional", "Functional", "Primary user journeys"],
  ["form_validation", "Form validation", "Input and feedback behavior"],
  ["navigation", "Navigation", "Routes and links"],
  ["api", "API", "Network response contracts"],
  ["visual", "Visual", "Visual comparisons"],
  ["accessibility", "Accessibility", "Accessible interaction checks"],
] as const;

export function normalizeRepository(value: string): string {
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\.git\/?$/i, "").replace(/\/$/, "");
  try {
    const url = new URL(trimmed);
    if (url.hostname.toLowerCase() !== "github.com" || url.username || url.password) return trimmed;
    const parts = url.pathname.replace(/\/$/, "").split("/").filter(Boolean);
    if (parts.length !== 2 || url.search || url.hash) return trimmed;
    return parts.join("/").replace(/\.git$/i, "");
  } catch { return trimmed; }
}

export function ProjectWizard() {
  const [step, setStep] = useState(0);
  const [sameRepo, setSameRepo] = useState(true);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm<WizardFormData>({
    resolver: zodResolver(WizardFormSchema) as any,
    defaultValues: { name: "", baseUrl: "", defaultEnvironment: "staging", authEnabled: false,
      crawlDepth: 2, maxPages: 30, testTypes: ["smoke", "functional"], autoHealMode: "suggest",
      defectSystem: "github_issues", ciProvider: "github_actions", githubTestRepo: "", githubDefectRepo: "",
      customHeaders: [], obeyRobotsTxt: true },
    mode: "onSubmit", reValidateMode: "onSubmit",
  });
  const { register, watch, setValue, trigger, formState: { errors } } = form;
  const selected = watch("testTypes");
  const values = watch();

  function normalize(field: "githubTestRepo" | "githubDefectRepo") {
    const value = normalizeRepository(form.getValues(field) || "");
    setValue(field, value);
  }

  async function next() {
    if (step === 0) {
      if (!form.getValues("authEnabled")) setValue("credentials", undefined);
      else if (!form.getValues("credentials.loginUrl")) setValue("credentials.loginUrl", undefined);
    }
    if (step === 2 && !form.getValues("testTypes").length) {
      form.setError("testTypes", { type: "required", message: "Choose at least one test type." });
      return;
    }
    if (step === 1) {
      normalize("githubTestRepo");
      if (sameRepo) setValue("githubDefectRepo", form.getValues("githubTestRepo"));
      else normalize("githubDefectRepo");
    }
    const fields: (keyof WizardFormData)[][] = [
      ["name", "baseUrl", "defaultEnvironment", "credentials"],
      ["githubTestRepo", "githubDefectRepo"],
      ["crawlDepth", "maxPages", "testTypes", "autoHealMode"],
    ];
    if (await trigger(fields[step] as any)) setStep(s => Math.min(3, s + 1));
  }

  async function submit(data: WizardFormData) {
    setBusy(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name, baseUrl: data.baseUrl, defaultEnvironment: data.defaultEnvironment,
          crawlDepth: data.crawlDepth, maxPages: data.maxPages, testTypes: data.testTypes,
          githubTestRepo: data.githubTestRepo, githubDefectRepo: data.githubDefectRepo,
          autoHealMode: data.autoHealMode, defectSystem: data.defectSystem, ciProvider: data.ciProvider,
          ...(data.authEnabled ? { credentials: data.credentials } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        const issues = projectValidationIssues(result);
        if (issues.length) {
          let firstStep: number | null = null;
          for (const issue of issues) {
            const field = issue.field.split(".")[0];
            const fieldStep = projectFieldStep(field);
            if (fieldStep === null) continue;
            form.setError(field as keyof WizardFormData, { type: "server", message: issue.message });
            if (firstStep === null || fieldStep < firstStep) firstStep = fieldStep;
          }
          if (firstStep !== null) setStep(firstStep);
          toast.error(issues[0].field + ": " + issues[0].message);
          return;
        }
        throw new Error(result.message || result.error || "Project creation failed");
      }
      refreshWorkspaceProjects();
      setCreated(result);
      toast.success("Project created");
    } catch (err) { toast.error(err instanceof Error ? err.message : "Project creation failed"); }
    finally { setBusy(false); }
  }

  if (created) return <div className="wizard-success">
    <span className="setup-icon"><CheckCircle2 size={22} /></span>
    <h2>{created.name} is ready to explore</h2>
    <p>Next, discover your application pages and review the generated scenarios.</p>
    <div className="flex flex-wrap gap-3">
      <Link className={buttonVariants({ size: "lg" })} href={`/crawler?projectId=${created.id}`}><Compass size={17} /> Discover pages</Link>
      <Link className={buttonVariants({ variant: "outline", size: "lg" })} href={`/settings?projectId=${created.id}`}><GitBranch size={17} /> Repository settings</Link>
      <Link className={buttonVariants({ variant: "ghost", size: "lg" })} href="/projects">All projects</Link>
    </div>
  </div>;

  return <div className="setup-wizard">
    <nav aria-label="Project setup steps" className="wizard-steps">
      {steps.map((label, index) => <button type="button" key={label} disabled={index > step}
        aria-current={index === step ? "step" : undefined} onClick={() => setStep(index)}
        className={"wizard-step " + (index === step ? "current" : index < step ? "done" : "")}>
        <span>{index < step ? <Check size={15} /> : index + 1}</span>{label}
      </button>)}
    </nav>
    <form className="wizard-card" onSubmit={event => { event.preventDefault(); if (step < 3) void next(); else void form.handleSubmit(submit, () => { toast.error("Please review the project settings."); setStep(0); })(); }}>
      {step === 0 && <>
        <div className="wizard-heading"><h2>Application details</h2><p>Tell TestPilot which application to test.</p></div>
        <div className="wizard-fields">
          <div><Label htmlFor="name">Project name</Label><Input id="name" placeholder="Storefront Web" {...register("name")} />{errors.name && <p className="field-error">{errors.name.message}</p>}</div>
          <div><Label htmlFor="baseUrl">Application URL</Label><Input id="baseUrl" placeholder="https://store.example.com" {...register("baseUrl")} />{errors.baseUrl && <p className="field-error">{errors.baseUrl.message}</p>}</div>
          <div><Label htmlFor="environment">Environment</Label><select id="environment" className="wizard-select" {...register("defaultEnvironment")}>
            <option value="staging">Staging</option><option value="development">Development</option><option value="production">Production</option>
          </select></div>
          <label className="wizard-check"><input type="checkbox" {...register("authEnabled")} /> Application requires a test login</label>
          {values.authEnabled && <div className="wizard-fields inset-fields">
            <div><Label htmlFor="test-user">Test username</Label><Input id="test-user" {...register("credentials.username")} /></div>
            <div><Label htmlFor="test-password">Test password</Label><Input id="test-password" type="password" {...register("credentials.password")} /></div>
            <div><Label htmlFor="login-url">Login URL (optional)</Label><Input id="login-url" placeholder="https://store.example.com/login" {...register("credentials.loginUrl")} />{errors.credentials?.loginUrl && <p className="field-error">{errors.credentials.loginUrl.message}</p>}</div>
          </div>}
        </div>
      </>}
      {step === 1 && <>
        <div className="wizard-heading"><h2>GitHub repositories</h2><p>Choose where generated tests and product defects belong.</p></div>
        <div className="repository-guide" aria-label="Repository roles">
          <div><span><GitBranch size={17} /></span><section><strong>Test repository</strong><p>Holds generated Playwright test files.</p></section></div>
          <div><span><Layers size={17} /></span><section><strong>Product repository</strong><p>Tracks issues found in your application.</p></section></div>
        </div>
        <div className="wizard-fields">
          <div><Label htmlFor="test-repo">Playwright test repository</Label>
            <Input id="test-repo" placeholder="owner/repository or GitHub URL" {...register("githubTestRepo", { onBlur: () => normalize("githubTestRepo") })} />
            <p className="field-help">Stores generated test files and reviewable pull requests.</p>
            {errors.githubTestRepo && <p className="field-error">{errors.githubTestRepo.message}</p>}</div>
          <label className="wizard-check"><input type="checkbox" checked={sameRepo} onChange={e => setSameRepo(e.target.checked)} /> Use the same repository for defects</label>
          {!sameRepo && <div><Label htmlFor="defect-repo">Product repository</Label>
            <Input id="defect-repo" placeholder="owner/repository or GitHub URL" {...register("githubDefectRepo", { onBlur: () => normalize("githubDefectRepo") })} />
            <p className="field-help">Receives product defect issues.</p>{errors.githubDefectRepo && <p className="field-error">{errors.githubDefectRepo.message}</p>}</div>}
          <div className="wizard-note"><GitBranch size={18} /><span>Repository names are saved with the project. You can finish the GitHub connection in Settings after creating it.</span></div>
        </div>
      </>}
      {step === 2 && <>
        <div className="wizard-heading"><h2>Test settings</h2><p>Choose discovery limits and the checks you want to generate.</p></div>
        <div className="wizard-fields">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label htmlFor="depth">Crawl depth</Label><Input id="depth" type="number" min={1} max={5} {...register("crawlDepth", { valueAsNumber: true })} />{errors.crawlDepth && <p className="field-error">{errors.crawlDepth.message}</p>}</div>
            <div><Label htmlFor="limit">Maximum pages</Label><Input id="limit" type="number" min={1} max={500} {...register("maxPages", { valueAsNumber: true })} />{errors.maxPages && <p className="field-error">{errors.maxPages.message}</p>}</div>
          </div>
          <div><Label>Test types</Label><div className="test-type-grid">
            {types.map(([id, label, description]) => <label key={id} className={"test-type-option " + (selected.includes(id) ? "selected" : "")}>
              <input type="checkbox" checked={selected.includes(id)} onChange={e => setValue("testTypes", e.target.checked ? [...selected, id] : selected.filter(t => t !== id), { shouldValidate: true })} />
              <span><strong>{label}</strong><small>{description}</small></span>
            </label>)}
          </div>{errors.testTypes && <p className="field-error">{errors.testTypes.message}</p>}</div>
          <div><Label htmlFor="healing">Self-healing mode</Label><select className="wizard-select" id="healing" {...register("autoHealMode")}>
            <option value="suggest">Suggest changes for review</option><option value="auto-safe">Automatically propose changes</option><option value="off">Off</option>
          </select></div>
        </div>
      </>}
      {step === 3 && <>
        <div className="wizard-heading"><h2>Review your project</h2><p>Confirm the details before creating your workspace project.</p></div>
        <div className="review-list">
          {[["Application", values.name + " · " + values.baseUrl], ["Environment", values.defaultEnvironment],
            ["Test repository", values.githubTestRepo], ["Product repository", sameRepo ? values.githubTestRepo : values.githubDefectRepo],
            ["Test settings", selected.join(", ") + " · " + values.maxPages + " pages"]].map(([label, value]) =>
            <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
      </>}
      <div className="wizard-footer">
        <Button type="button" variant="outline" disabled={step === 0 || busy} onClick={() => setStep(s => s - 1)}><ArrowLeft size={16} /> Back</Button>
        {step < 3 ? <Button type="submit" size="lg">Continue <ArrowRight size={16} /></Button>
          : <Button type="submit" size="lg" disabled={busy}><Sparkles size={16} /> {busy ? "Creating…" : "Create project"}</Button>}
      </div>
    </form>
  </div>;
}
