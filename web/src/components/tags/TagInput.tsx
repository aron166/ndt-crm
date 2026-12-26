"use client";

import { useState, useRef } from "react";
import { FormError } from "@/components/ui/FormError";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DEFAULT_STAGE_COLORS as PRESET_COLORS, DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import { TagChip } from "./TagChip";
import { addTag, removeTag, type TaggableType } from "@/app/actions/tags";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

interface Tag { id: number; name: string; color: string; }

interface TagInputProps {
  taggableType: TaggableType;
  taggableId: number;
  initialTags: Tag[];
}

export function TagInput({ taggableType, taggableId, initialTags }: TagInputProps) {
  const [tags, setTags] = useState<Tag[]>(initialTags);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Tag[]>([]);
  const [open, setOpen] = useState(false);
  const [pendingColor, setPendingColor] = useState<string>(DEFAULT_DATA_COLOR);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useBusy();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  /** Shuts the list, also one that is still on its way: it would open over what a failed save says. */
  function shut() {
    if (timerRef.current) clearTimeout(timerRef.current);
    asked.current++;
    setSuggestions([]);
    setOpen(false);
  }

  /** One change: what it says is on the page at once, and `undo` takes it back when it was not saved. */
  function save(work: () => Promise<{ error?: string }>, undo: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await work().catch(() => ({ error: NOT_SAVED }));
      if (res.error) { undo(); setError(res.error); }
    });
  }

  async function fetchSuggestions(q: string) {
    const mine = ++asked.current;
    // Without the list a tag can still be typed and made.
    const data: Tag[] = await fetch(`/api/search/tags?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => []);
    if (mine !== asked.current) return;
    // filter out already-applied tags
    setSuggestions(data.filter((t) => !tags.some((ex) => ex.id === t.id)));
    setOpen(true);
  }

  function handleInput(e: React.ChangeEvent<HTMLInputElement>) {
    const q = e.target.value;
    setQuery(q);
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!q.trim()) { shut(); return; }
    timerRef.current = setTimeout(() => fetchSuggestions(q), 150);
  }

  function applyTag(tag: Tag) {
    if (tags.some((t) => t.id === tag.id)) return;
    setQuery("");
    shut();
    setTags((prev) => [...prev, tag]);
    save(() => addTag(taggableType, taggableId, tag.name, tag.color), () => setTags((prev) => prev.filter((t) => t.id !== tag.id)));
  }

  function createAndApply() {
    const name = query.trim();
    if (!name) return;
    setQuery("");
    shut();
    save(async () => {
      const res = await addTag(taggableType, taggableId, name, pendingColor);
      if (res.tag) setTags((prev) => [...prev, res.tag]);
      return res;
    }, () => setQuery(name));
  }

  function handleRemove(tagId: number) {
    const was = tags;
    setTags((prev) => prev.filter((t) => t.id !== tagId));
    save(() => removeTag(taggableType, taggableId, tagId), () => setTags(was));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); createAndApply(); }
    if (e.key === "Escape") shut();
  }

  const exactMatch = suggestions.some((s) => s.name.toLowerCase() === query.trim().toLowerCase());

  return (
    <div ref={containerRef} className="space-y-2">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => <TagChip key={t.id} name={t.name} color={t.color} onRemove={() => handleRemove(t.id)} />)}
        </div>
      )}

      <div className="relative">
        <Input
          type="text"
          value={query}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          onFocus={() => { if (query) fetchSuggestions(query); }}
          placeholder="Add a tag"
          aria-label="Add a tag"
          disabled={isPending}
        />

        {open && (
          <div className="absolute z-50 mt-1 w-full rounded-[var(--ui-radius-surface)] bg-[var(--ui-surface-overlay)] shadow-[var(--ui-shadow-overlay)]">
            {suggestions.map((s) => (
              <Button
                key={s.id}
                type="button"
                variant="ghost"
                size="sm"
                onMouseDown={(e) => { e.preventDefault(); applyTag(s); }}
                className="w-full justify-start font-normal"
              >
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                {s.name}
              </Button>
            ))}
            {!exactMatch && query.trim() && (
              <>
                {suggestions.length > 0 && <div className="border-t border-[var(--ui-border)]" />}
                <div className="px-3 py-2">
                  <p className="text-[var(--ui-text-muted)] mb-1.5">
                    Create: <strong>{query.trim()}</strong>
                  </p>
                  <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                    {PRESET_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onMouseDown={(e) => { e.preventDefault(); setPendingColor(c); }}
                        aria-label={`Colour ${c}`} aria-pressed={pendingColor === c}
                        className="w-6 h-6 rounded-full"
                        style={{
                          backgroundColor: c,
                          outline: pendingColor === c ? `2px solid ${c}` : "none",
                          outlineOffset: "2px",
                        }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn-text"
                    onMouseDown={(e) => { e.preventDefault(); createAndApply(); }}
                  >
                    or press Enter to create
                  </button>
                </div>
              </>
            )}
            {suggestions.length === 0 && exactMatch && (
              <div className="px-3 py-2 text-[var(--ui-text-muted)]">Already added</div>
            )}
          </div>
        )}
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}
