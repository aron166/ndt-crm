"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Drop } from "@/components/Drop";
import s from "@/components/drop.module.css";
import { useUrlFilter } from "@/components/use-url-filter";

interface TagOption { id: number; name: string; color: string }

/** Only what carries a tag. The tag that is on stands in the button, so a short list never looks like the full one. */
export function TagFilter({ activeTagName }: { activeTagName?: string }) {
  return (
    <Drop label={activeTagName ? `Tag: ${activeTagName}` : "Tag"} on={!!activeTagName} width={240}>
      {(close) => <TagList active={activeTagName} close={close} />}
    </Drop>
  );
}

function TagList({ active, close }: { active?: string; close: () => void }) {
  const [set] = useUrlFilter();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<TagOption[] | null>(null);
  useEffect(() => {
    let live = true;
    const wait = setTimeout(() => {
      fetch(`/api/search/tags?q=${encodeURIComponent(query)}`).then((r) => r.json()).then((o) => { if (live) setOptions(o); }).catch(() => { if (live) setOptions([]); });
    }, query ? 150 : 0);
    return () => { live = false; clearTimeout(wait); };
  }, [query]);
  const pick = (tag: string | null) => { set({ tag }); close(); };
  return (
    <>
      <div className={s.field}><input className="input-ds" autoFocus value={query} aria-label="Search tags" placeholder="Tag name" onChange={(e) => setQuery(e.target.value)} /></div>
      {options?.length === 0 && <p className={s.hint}>No tags</p>}
      {(active || (options && options.length > 0)) && (
        <div className={s.list}>
          {active && <button type="button" className={s.item} onClick={() => pick(null)}><span className={s.itemText}>All tags</span></button>}
          {options?.map((t) => {
            const on = t.name.toLowerCase() === active?.toLowerCase();
            return (
              <button key={t.id} type="button" className={s.item} data-on={on || undefined} aria-pressed={on} onClick={() => pick(t.name)}>
                <span className={s.dot} style={{ background: t.color }} aria-hidden />
                <span className={s.itemText}>{t.name}</span>
                {on && <Check size={16} aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
