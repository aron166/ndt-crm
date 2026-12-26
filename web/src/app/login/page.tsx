import { AstryxProviders } from "@/components/layout/AstryxProviders";
import { LoginForm } from "./LoginForm";
import s from "./login.module.css";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AstryxProviders>
      <main className={s.page}>
        <div className={s.card}>
          <span className={s.mark} aria-hidden>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M3 12 C7 4, 11 20, 15 12 S 21 4, 21 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </span>
          <h1 className={s.title}>Sign in to Helm CRM</h1>
          <LoginForm />
        </div>
      </main>
    </AstryxProviders>
  );
}
