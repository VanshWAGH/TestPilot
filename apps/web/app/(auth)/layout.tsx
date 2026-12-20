import { AuthBrand, AuthHero } from "@/components/auth/auth-hero";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="auth-page concept-auth-page">
    <AuthHero />
    <main className="auth-main">
      <div className="auth-mobile-brand"><AuthBrand /></div>
      <div className="auth-wrap">{children}</div>
    </main>
  </div>;
}
