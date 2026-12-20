import { SignIn } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { accountAppearance } from "@/components/auth/account-appearance";

export default function AccountPage() {
  return <section className="account-card">
    <div className="account-kicker">Welcome back</div>
    <h1>Sign in</h1>
    <p className="account-lead">Access your quality workspace.</p>
    <Suspense fallback={<div role="status" className="h-56 rounded-xl bg-slate-100 animate-pulse" />}>
      <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" forceRedirectUrl="/" appearance={accountAppearance} />
    </Suspense>
    <p className="account-switch">New to TestPilot? <Link href="/sign-up">Create an account</Link></p>
  </section>;
}
