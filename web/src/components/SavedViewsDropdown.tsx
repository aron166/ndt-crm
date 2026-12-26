"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Check } from "lucide-react";
import { FormError } from "@/components/ui/FormError";
import { Drop } from "@/components/Drop";
import { createSavedView, deleteSavedView } from "@/app/actions/saved-views";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import s from "./drop.module.css";

interface SavedView {
  id: number;
  name: string;
  filters: unknown;
}

interface SavedViewsDropdownProps {
  entityType: "company" | "person" | "deal" | "task" | "lead";
  basePath: string;           // e.g. "/companies"
  currentParams: Record<string, string>; // current active filter params (no page/fa)
  views: SavedView[];
}

function filtersToParams(filters: unknown): Record<string, string> {
  if (!filters || typeof filters !== "object") return {};
  return Object.fromEntries(
    Object.entries(filters as Record<string, unknown>).filter(([, v]) => v != null && v !== "")
  ) as Record<string, string>;
}

function isActiveView(view: SavedView, current: Record<string, string>): boolean {
  const saved = filtersToParams(view.filters);
  const savedKeys = Object.keys(saved).sort();
  const currentKeys = Object.keys(current).filter((k) => current[k]).sort();
  if (savedKeys.join(",") !== currentKeys.join(",")) return false;
  return savedKeys.every((k) => saved[k] === current[k]);
}

export function SavedViewsDropdown({ entityType, basePath, currentParams, views }: SavedViewsDropdownProps) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy(() => setError(NOT_SAVED));

  const activeView = views.find((v) => isActiveView(v, currentParams));
  const hasFilters = Object.values(currentParams).some(Boolean);

  const applyView = (view: SavedView) => router.push(`${basePath}?${new URLSearchParams(filtersToParams(view.filters))}`);

  function handleSave(close: () => void) {
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      const res = await createSavedView(entityType, name, currentParams);
      if ("error" in res) { setError(res.error); return; }
      setName("");
      close();
    });
  }

  function handleDelete(id: number) {
    setError(null);
    startTransition(async () => {
      // A view used as a campaign's outreach target list refuses to delete.
      // Swallowing that would look like the delete worked and leave the view
      // on screen with no reason given.
      const res = await deleteSavedView(id);
      if (res?.error) setError(res.error);
    });
  }

  const reset = () => { setSaving(false); setError(null); };

  return (
    <Drop label={activeView ? activeView.name : "Views"} on={!!activeView} width={248} onClose={reset}>
      {(close) => (
        <>
          {views.length > 0 && (
            <div className={s.list}>
              {views.map((v) => {
                const active = v === activeView;
                return (
                  <div key={v.id} className={s.line}>
                    <button type="button" className={s.item} data-on={active || undefined} aria-current={active ? "true" : undefined} onClick={() => { applyView(v); close(); }}>
                      <span className={s.itemText}>{v.name}</span>
                      {active && <Check size={16} aria-hidden />}
                    </button>
                    <button type="button" className="btn sm icon ghost" aria-label={`Delete: ${v.name}`} title="Delete" disabled={isPending} onClick={() => handleDelete(v.id)}><Trash2 aria-hidden /></button>
                  </div>
                );
              })}
            </div>
          )}
          {hasFilters && !saving && (
            <div className={s.list}>
              <button type="button" className={s.item} onClick={() => setSaving(true)}><Plus size={16} aria-hidden /><span className={s.itemText}>Save this view</span></button>
            </div>
          )}
          {saving && (
            <div className={s.field}>
              <input
                className="input-ds" autoFocus value={name} aria-label="View name" placeholder="View name"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") handleSave(close); }}
              />
              <button type="button" className="btn primary" onClick={() => handleSave(close)} disabled={!name.trim() || isPending}>Save</button>
            </div>
          )}
          <FormError>{error}</FormError>
          {!hasFilters && views.length === 0 && <p className={s.hint}>Filter the list first, then save it as a view.</p>}
        </>
      )}
    </Drop>
  );
}
