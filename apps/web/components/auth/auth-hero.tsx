import { Activity, Check, FileCode2, ListChecks, Sparkles } from "lucide-react";

export function AuthBrand() {
  return <div className="auth-brand"><span className="auth-logo"><Sparkles size={23} aria-hidden="true" /></span>TestPilot</div>;
}

export function AuthHero() {
  return <aside className="auth-hero concept-auth-hero">
    <AuthBrand />
    <div className="auth-pitch">
      <span className="auth-eyebrow"><Sparkles size={14} aria-hidden="true" /> Quality workspace</span>
      <h1>From application to automated tests.</h1>
      <p className="auth-sub">Discover your application, generate Playwright scenarios, and track test results in one workspace.</p>
      <div className="auth-preview" aria-label="Illustrative TestPilot workflow">
        <div className="auth-preview-header"><span><Activity size={17} aria-hidden="true" /> Workspace activity</span><small>Example</small></div>
        <div className="auth-preview-row"><span className="auth-preview-icon"><ListChecks size={18} aria-hidden="true" /></span><div><strong>Scenario generation</strong><p>Application journeys</p></div><span className="auth-preview-check"><Check size={14} aria-hidden="true" /> Ready</span></div>
        <div className="auth-preview-row"><span className="auth-preview-icon"><FileCode2 size={18} aria-hidden="true" /></span><div><strong>Playwright tests</strong><p>Generated test files</p></div><span className="auth-preview-check"><Check size={14} aria-hidden="true" /> Ready</span></div>
      </div>
    </div>
    <div className="auth-bottom">TestPilot · Quality workspace</div>
  </aside>;
}
