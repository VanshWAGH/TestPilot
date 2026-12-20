import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { accountAppearance } from "@/components/auth/account-appearance";

export default function AccountPage() {
  return <section className="account-card">
    <div className="account-kicker">Get started</div>
    <h1>Create an account</h1>
    <p className="account-lead">Set up your workspace to start testing.</p>
    <Suspense fallback={<div role="status" className="h-56 rounded-xl bg-slate-100 animate-pulse" />}>
      <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" forceRedirectUrl="/" appearance={accountAppearance} />
    </Suspense>
    <p className="account-switch">Already have an account? <Link href="/sign-in">Sign in</Link></p>
  </section>;
}
