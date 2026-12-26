import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { RepoData } from "@/lib/patchnotes/github";
import { PATCH_UI } from "@/lib/patchnotes/labels";
import type { PatchState } from "@/lib/patchnotes/repos";
import { IssueFold } from "./IssueFold";
import { StepChecklist } from "./StepChecklist";
import m from "./patchnotes.module.css";

const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" });

/** One repository: what waits, then what was finished, the newest first, with the steps to try. */
export function RepoSection({ r, marks }: { r: RepoData; marks: Map<string, Record<number, PatchState>> }) {
  return (
    <Section title={r.repo} count={r.merged28 > 0 ? PATCH_UI.merged(r.merged7, r.merged28) : undefined}>
      <IssueFold label={PATCH_UI.decisionAron} items={r.decisionAron} />
      <IssueFold label={PATCH_UI.backlog} items={r.backlog} />
      {r.merged.length === 0 ? <p className={f.hint}>{PATCH_UI.noMerged}</p> : (
        <ul className={m.changes}>
          {r.merged.map((p) => (
            <li key={p.number} className={m.change}>
              <a className={f.link} href={p.url} target="_blank" rel="noopener noreferrer">{p.title}</a>
              <p className={f.hint}>{date(p.mergedAt)}, {p.author}, #{p.number}</p>
              {p.steps.length > 0 && <StepChecklist repo={r.repo} prNumber={p.number} prTitle={p.title} steps={p.steps} initial={marks.get(`${r.repo}#${p.number}`) ?? {}} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
