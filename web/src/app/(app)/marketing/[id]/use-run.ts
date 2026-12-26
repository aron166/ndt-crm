"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useBusy } from "@/lib/use-busy";

type Answer = { ok: boolean; error?: string } | { error?: string; success?: boolean };

/** One save at a time on the review page: its error in words, then the fresh page. */
export function useRun() {
  const router = useRouter();
  const [busy, start] = useBusy();
  const [error, setError] = useState<string | null>(null);
  function run(fn: () => Promise<Answer>, after?: () => void) {
    setError(null);
    start(async () => {
      try {
        const res = await fn();
        if (("ok" in res && !res.ok) || res.error) return setError(res.error ?? "Something went wrong. Try again.");
        after?.();
        router.refresh();
      } catch {
        setError("Something went wrong. Try again.");
      }
    });
  }
  return { busy, error, setError, run };
}
