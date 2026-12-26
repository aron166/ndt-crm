"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

type Answer = { ok: boolean; error?: string } | { error?: string; success?: boolean };

/** One save at a time on the review page: its error in words, then the fresh page. */
export function useRun() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useBusy(() => setError(NOT_SAVED));
  function run(fn: () => Promise<Answer>, after?: () => void) {
    setError(null);
    start(async () => {
      const res = await fn();
      if (("ok" in res && !res.ok) || res.error) return setError(res.error ?? NOT_SAVED);
      after?.();
      router.refresh();
    });
  }
  return { busy, error, setError, run };
}
