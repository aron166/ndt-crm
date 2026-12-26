"use client";

import { useCallback, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Changes some of the filters in the address and keeps the rest. A new filter starts at the first page. */
export function useUrlFilter(): [(change: Record<string, string | null>) => void, boolean] {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [pending, start] = useTransition();
  const set = useCallback((change: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(change)) { if (value) next.set(key, value); else next.delete(key); }
    next.delete("page");
    const query = next.toString();
    start(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  }, [router, path, params]);
  return [set, pending];
}
