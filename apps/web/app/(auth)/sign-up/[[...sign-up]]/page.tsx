import Link from "next/link";
import { Github, ShieldCheck } from "lucide-react";

export default function SignUpPage() {
  return (
    <section className="account-card space-y-5">
      <div>
        <div className="account-kicker">Get started</div>
        <h1>Create an account</h1>
        <p className="account-lead">
          Sign up with GitHub to create your TestPilot workspace automatically.
        </p>
      </div>

      <a
        href="/api/auth/github"
        className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
      >
        <Github className="h-4 w-4" />
        Sign up with GitHub
      </a>

      <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
        <span>
          Your personal QA workspace is provisioned automatically on first GitHub sign-in.
        </span>
      </div>

      <p className="account-switch">
        Already have an account? <Link href="/sign-in">Sign in</Link>
      </p>
    </section>
  );
}
