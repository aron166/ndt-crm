"use client";

import { useCallback, useEffect, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AskedAddress, onLinkPressed } from "./asked-address";

/** One for all controls of the page: a tag picked right after a typed word must know of the word. */
const asked = new AskedAddress();
let users = 0;
/** A change was asked for and is not in the address yet. */
export const filterWaits = () => asked.waiting;

/** Changes some of the filters in the address and keeps the rest. */
export function useUrlFilter(): [(change: Record<string, string | null>) => void, boolean] {
  const router = useRouter(), path = usePathname(), live = useSearchParams().toString();
  const [pending, start] = useTransition();
  // With the last control the page goes, and what was asked on it.
  useEffect(() => { users++; return () => { if (--users === 0) asked.forget(); }; }, []);
  useEffect(() => onLinkPressed(() => asked.forget()), []);
  useEffect(() => { asked.arrived(path, live); }, [path, live]);
  const set = useCallback((change: Record<string, string | null>) => {
    const query = asked.next(change);
    start(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  }, [router, path]);
  return [set, pending];
}
