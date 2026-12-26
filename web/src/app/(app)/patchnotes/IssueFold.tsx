import f from "@/components/frame/form.module.css";
import type { Issue } from "@/lib/patchnotes/github";
import m from "./patchnotes.module.css";

/** The open issues of a repository under one line; nothing when there are none. */
export function IssueFold({ label, items }: { label: string; items: Issue[] }) {
  if (items.length === 0) return null;
  return (
    <details className={m.fold}>
      <summary>{label} <span className={f.muted}>{items.length}</span></summary>
      <ul className={f.lines}>
        {items.map((i) => <li key={i.number} className={f.line}><span><a className={f.link} href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a> <span className={f.muted}>#{i.number}</span></span></li>)}
      </ul>
    </details>
  );
}
