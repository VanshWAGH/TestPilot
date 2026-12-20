import { Sparkles } from "lucide-react";

export function AuthHero() {
  return <aside className="auth-hero concept-auth-hero">
    <div className="auth-brand"><span className="auth-logo"><Sparkles size={23} /></span>TestPilot</div>
    <div className="auth-pitch">
      <span className="auth-eyebrow"><Sparkles size={14} /> Quality workspace</span>
      <h1>Ship with confidence.</h1>
      <p className="auth-sub">Discover your application, generate test scenarios, and follow every quality run in one workspace.</p>
      <div className="auth-chart" aria-label="Illustrative test activity">
        <div className="auth-chart-head"><span>Test activity</span><span>Example</span></div>
        <div className="auth-chart-bars" aria-hidden="true">{[38,56,47,73,64,83,94].map((height, index) => <i key={index} style={{ height: height + "%" }} />)}</div>
        <div className="auth-chart-foot"><span>Last 7 days</span><span>94% pass rate</span></div>
      </div>
    </div>
    <div className="auth-bottom">TestPilot · Quality workspace</div>
  </aside>;
}
