"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { NOT_A_CRM_USER } from "@/lib/crm-user-message";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";

// The proxy sends signed-in accounts without a CRM user here with ?denied=1.
const noSubscribe = () => () => {};
const readDenied = () => new URLSearchParams(window.location.search).has("denied");

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const denied = useSyncExternalStore(noSubscribe, readDenied, () => false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError("Wrong email address or password.");
      setLoading(false);
    } else {
      router.push("/");
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className={f.form}>
      <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="username" required autoFocus className="input-ds" /></Field>
      <Field label="Password"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="input-ds" /></Field>
      {(error || denied) && <p className={f.error} role="alert">{error ?? NOT_A_CRM_USER}</p>}
      <button type="submit" disabled={loading} className="btn primary">{loading ? "Signing in..." : "Sign in"}</button>
    </form>
  );
}
