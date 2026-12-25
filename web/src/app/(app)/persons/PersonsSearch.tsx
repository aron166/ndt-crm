"use client";

import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";

export function PersonsSearch({ search }: { search: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState(search);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setValue(e.target.value);
    clearTimeout((window as unknown as { _searchTimer: ReturnType<typeof setTimeout> })._searchTimer);
    (window as unknown as { _searchTimer: ReturnType<typeof setTimeout> })._searchTimer = setTimeout(() => {
      const params = new URLSearchParams();
      if (e.target.value) params.set("search", e.target.value);
      params.set("page", "1");
      router.push(`${pathname}?${params.toString()}`);
    }, 300);
  }

  return (
    <Input
      placeholder="Search by name, email, phone..."
      value={value}
      onChange={handleChange}
      className="max-w-sm"
    />
  );
}
