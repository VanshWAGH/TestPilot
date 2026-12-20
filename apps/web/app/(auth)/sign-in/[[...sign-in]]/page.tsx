import Link from "next/link";
import { Github, ShieldCheck } from "lucide-react";

const ERROR_MESSAGES: Record<string, string> = {
  github_oauth_not_configured:
    "GitHub OAuth is not configured yet (set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET).",
  invalid_oauth_state: "OAuth state mismatch. Please try signing in again.",
  token_exchange_failed: "Failed to exchange GitHub OAuth code for an access token.",
  github_user_fetch_failed: "Could not retrieve your GitHub profile.",
  github_oauth_error: "Unexpected error during GitHub sign-in.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const errorMessage = params?.error
    ? ERROR_MESSAGES[params.error] || `Authentication error: ${params.error}`
    : null;

  return (
    <section className="account-card space-y-5">
      <div>
        <div className="account-kicker">Welcome back</div>
        <h1>Sign in</h1>
        <p className="account-lead">
          Access your TestPilot QA workspace using your GitHub account.
        </p>
      </div>

      {errorMessage && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
          {errorMessage}
        </div>
      )}

      <a
        href="/api/auth/github"
        className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-foreground px-4 py-3 text-sm font-semibold text-background transition-opacity hover:opacity-90"
      >
        <Github className="h-4 w-4" />
        Continue with GitHub
      </a>

      <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-secondary/30 px-3 py-2 text-[11px] text-muted-foreground">
        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
        <span>
          Uses OAuth 2.0 (`read:user`, `user:email`) with signed HTTP-only session cookies.
        </span>
      </div>

      <p className="account-switch">
        New to TestPilot? <Link href="/sign-up">Create an account</Link>
      </p>
    </section>
  );
}
