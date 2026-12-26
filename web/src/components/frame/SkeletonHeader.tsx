"use client";

import type { ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { placeOf } from "@/components/layout/nav-items";
import { PageHeader } from "./PageHeader";

/** Where somebody is going: the loading page of a list also stands in for the pages under it, until their own takes over. */
export function useAt(at: string) {
  const path = usePathname(), query = useSearchParams().toString();
  const own = placeOf(at), here = placeOf(query ? `${path}?${query}` : path);
  // Another room: the address has not moved yet, so the page that asked for the header knows better.
  const tab = here && here.room === own?.room ? here.tab.href : at;
  const page = tab.split("?")[0];
  return { at: tab, own: tab === at, record: tab !== at || !own ? false : path !== page && path.startsWith(`${page}/`) };
}

/** The header of a loading page: the tab that was clicked, not the one of the parent. */
export function SkeletonHeader({ at, record, main }: { at: string; record?: ReactNode; main?: ReactNode }) {
  const here = useAt(at);
  return <PageHeader at={here.at} record={record} main={here.own ? main : undefined} />;
}
