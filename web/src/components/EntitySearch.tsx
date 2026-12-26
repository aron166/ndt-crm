"use client";

import { useState, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Option {
  id: number;
  label: string;
  sub?: string;
}

interface EntitySearchProps {
  endpoint: string; // e.g. /api/search/companies
  placeholder: string;
  value: Option | null;
  onChange: (val: Option | null) => void;
  disabled?: boolean;
  /** From FormField: the label belongs to the search box. */
  id?: string;
}

/** At the foot of a dialog the list would open out of sight. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest" });

export function EntitySearch({
  endpoint,
  placeholder,
  value,
  onChange,
  disabled,
  id,
}: EntitySearchProps) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Option[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  function handleInput(e: React.ChangeEvent<HTMLInputElement>) {
    const q = e.target.value;
    setQuery(q);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!q.trim()) { setOptions([]); setOpen(false); return; }
    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`${endpoint}?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setOptions(data);
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 200);
  }

  function handleSelect(opt: Option) {
    onChange(opt);
    setQuery("");
    setOptions([]);
    setOpen(false);
  }

  function handleClear() {
    onChange(null);
    setQuery("");
  }

  if (value) {
    return (
      <div className="flex min-h-[var(--ui-control-h)] items-center gap-2 rounded-[var(--ui-radius-control)] border border-[var(--ui-control-border)] bg-[var(--ui-surface)] pr-0.5 pl-3 text-[length:var(--ui-text-md)] text-[var(--ui-text)] pointer-coarse:min-h-[var(--ui-control-h-touch)] pointer-coarse:text-base">
        <span className="flex-1 truncate">{value.label}</span>
        {value.sub && <span className="shrink-0 text-[length:var(--ui-text-sm)] text-[var(--ui-text-muted)]">{value.sub}</span>}
        {!disabled && (
          <Button type="button" variant="ghost" size="icon-xs" onClick={handleClear} aria-label="Clear">
            <X className="size-3.5" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <Input
        id={id}
        type="text"
        value={query}
        onChange={handleInput}
        placeholder={placeholder}
        disabled={disabled}
      />
      {loading && (
        <span className="absolute top-1/2 right-3 -translate-y-1/2 text-[var(--ui-text-muted)]" role="status" aria-label="Searching">…</span>
      )}
      {open && (options.length > 0 || (!loading && query.length > 1)) && (
        <ul ref={intoView} className="absolute z-50 mt-1 max-h-[220px] w-full list-none overflow-y-auto rounded-[var(--ui-radius-popup)] bg-[var(--ui-surface-overlay)] p-1 shadow-[var(--ui-shadow-overlay)]">
          {options.length === 0 && <li className="px-2.5 py-2 text-[var(--ui-text-muted)]">No results</li>}
          {options.map((opt) => (
            <li key={opt.id}>
              <button
                type="button" title={opt.label}
                className="flex min-h-[var(--ui-control-h)] w-full cursor-pointer items-center gap-2 rounded-[var(--ui-radius-small)] px-2.5 text-left text-[length:var(--ui-text-md)] hover:bg-[var(--ui-hover)] focus-visible:bg-[var(--ui-hover)] focus-visible:outline-none pointer-coarse:min-h-[var(--ui-control-h-touch)] pointer-coarse:text-base"
                onClick={() => handleSelect(opt)}
              >
                <span className="flex-1 truncate">{opt.label}</span>
                {opt.sub && <span className="max-w-[45%] shrink-0 truncate text-[length:var(--ui-text-sm)] text-[var(--ui-text-muted)]">{opt.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
