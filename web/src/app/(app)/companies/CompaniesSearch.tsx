"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import k from "@/components/astryx/page.module.css";

function useFilterPush() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Preserve every other active filter param; only touch this one and the page.
  return useCallback(
    (param: "search" | "fa", value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value) params.set(param, value);
      else params.delete(param);
      params.set("page", "1");
      router.push(`${pathname}?${params.toString()}`);
    },
    [router, pathname, searchParams]
  );
}

function CompaniesSearchInner({ search }: { search: string }) {
  const push = useFilterPush();
  const [value, setValue] = useState(search);

  // Keep the textbox in sync when the applied search changes via chip removal,
  // a loaded saved view, or back/forward navigation.
  useEffect(() => {
    setValue(search);
  }, [search]);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setValue(e.target.value);
    clearTimeout((window as unknown as { _searchTimer: ReturnType<typeof setTimeout> })._searchTimer);
    (window as unknown as { _searchTimer: ReturnType<typeof setTimeout> })._searchTimer = setTimeout(
      () => push("search", e.target.value),
      300
    );
  }

  return (
    <Input
      placeholder="Cég, adószám vagy város" // PROPOSAL copy
      aria-label="Keresés a cégek között"
      value={value}
      onChange={handleChange}
      className="w-full max-w-sm"
    />
  );
}

function IncludeFaInner({ includeFA }: { includeFA: boolean }) {
  const push = useFilterPush();
  return (
    <label className={`flex min-h-11 items-center gap-2 cursor-pointer ${k.muted}`}>
      <input type="checkbox" checked={includeFA} onChange={(e) => push("fa", e.target.checked ? "1" : "")} className="rounded" />
      F.A. cégek is {/* PROPOSAL copy */}
    </label>
  );
}

export function IncludeFa(props: { includeFA: boolean }) {
  return (
    <Suspense fallback={null}>
      <IncludeFaInner {...props} />
    </Suspense>
  );
}

export function CompaniesSearch(props: { search: string }) {
  return (
    <Suspense fallback={null}>
      <CompaniesSearchInner {...props} />
    </Suspense>
  );
}
