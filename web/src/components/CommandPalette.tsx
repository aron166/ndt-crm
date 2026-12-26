"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, CheckSquare, Search, Tag, Users, X } from "lucide-react";
import { globalSearch, type SearchResults } from "@/app/actions/search";
import { useModal } from "@/components/layout/use-modal";
import { useBusy } from "@/lib/use-busy";
import { familyFirst } from "@/lib/utils";
import { PipelineStatusBadge } from "./PipelineStatusBadge";
import { TaskStatusBadge } from "./TaskStatusBadge";
import s from "./command-palette.module.css";

interface Hit { key: string; href: string; label: string; sub?: string | null; end?: React.ReactNode }
interface Group { label: string; icon: typeof Tag; hits: Hit[] }

const groupsOf = (r: SearchResults): Group[] => [
  { label: "Companies", icon: Building2, hits: r.companies.map((c) => ({ key: `c${c.id}`, href: `/companies/${c.id}`, label: c.name, sub: c.city, end: c.pipelineStatus && <PipelineStatusBadge status={c.pipelineStatus} /> })) },
  { label: "People", icon: Users, hits: r.persons.map((p) => ({ key: `p${p.id}`, href: `/persons/${p.id}`, label: familyFirst(p) ?? "-", sub: p.company })) },
  { label: "Tasks", icon: CheckSquare, hits: r.tasks.map((t) => ({ key: `t${t.id}`, href: `/tasks/${t.id}`, label: t.title, sub: t.companyName, end: <TaskStatusBadge status={t.status} /> })) },
  { label: "Tags", icon: Tag, hits: r.tags.map((t) => ({ key: `g${t.id}`, href: `/companies?tag=${encodeURIComponent(t.name)}`, label: t.name, end: <><span className={s.dot} style={{ background: t.color }} /><span className={s.count}>{t.count}</span></> })) },
].filter((g) => g.hits.length > 0);

/** Search over everything, from the menu, the header of a phone, or Ctrl K. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const el = useRef<HTMLDialogElement>(null);
  useModal(el, open);
  return (
    <dialog ref={el} className={s.palette} aria-label="Search" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {open && <Finder onClose={onClose} />}
    </dialog>
  );
}

/** Mounted only while the window is open: every search starts empty. */
function Finder({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; groups: Group[] }>({ q: "", groups: [] });
  const [active, setActive] = useState(0);
  const [broken, setBroken] = useState<string | null>(null); // the word that got no answer
  const asked = query.trim();
  const [, run] = useBusy(() => {}); // said below, not as a failed save
  const groups = asked ? found.groups : [], hits = groups.flatMap((g) => g.hits);

  useEffect(() => {
    if (!asked) return;
    let current = true; // the answer to an older word may come later than the newer one
    const wait = setTimeout(() => run(async () => {
      const r = await globalSearch(asked).catch((e) => { if (current) setBroken(asked); throw e; });
      if (current) { setFound({ q: asked, groups: groupsOf(r) }); setActive(0); }
    }), 150);
    return () => { current = false; clearTimeout(wait); };
  }, [asked, run]);
  useEffect(() => { document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [id, active]);

  const go = (hit: Hit) => { onClose(); router.push(hit.href); };
  function onKeyDown(e: React.KeyboardEvent) {
    if (hits.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, hits.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (e.key === "Enter") { e.preventDefault(); go(hits[active]); }
  }

  return (
    <div className={s.panel}>
      <div className={s.top}>
        <Search size={16} aria-hidden />
        <input
          ref={input} data-bare className={s.input} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} autoComplete="off" enterKeyHint="go"
          role="combobox" aria-label="Search" aria-expanded={hits.length > 0} aria-controls={`${id}-list`} aria-activedescendant={hits.length > 0 ? `${id}-${active}` : undefined} aria-autocomplete="list" placeholder="Company, person, task or tag"
        />
        {query && <button type="button" className="btn sm icon ghost" aria-label="Clear" onClick={() => { setQuery(""); input.current?.focus(); }}><X aria-hidden /></button>}
        <button type="button" className={`btn-text ${s.close}`} onClick={onClose}>Close</button>
      </div>
      {hits.length > 0 && (
        <div id={`${id}-list`} role="listbox" aria-label="Results" className={s.list}>
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className={s.group} aria-hidden>{g.label}</div>
              {g.hits.map((hit) => {
                const i = hits.indexOf(hit);
                return (
                  <button key={hit.key} id={`${id}-${i}`} type="button" role="option" aria-selected={i === active} tabIndex={-1} className={s.item} onClick={() => go(hit)} onMouseMove={() => setActive(i)}>
                    <g.icon size={16} strokeWidth={1.7} aria-hidden />
                    <span className={s.words} title={hit.label}><b>{hit.label}</b>{hit.sub && <span>{hit.sub}</span>}</span>
                    {hit.end}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <div role="status">{asked && broken === asked && found.q !== asked ? <p className={s.none}>No connection. Try again.</p> : asked && found.q === asked && hits.length === 0 && <p className={s.none}>Nothing found for “{asked}”.</p>}</div>
      <div className={s.keys} aria-hidden><span>↑↓ choose</span><span>Enter open</span><span>Esc close</span></div>
    </div>
  );
}
