import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { UI, VERDICT_LABEL } from "@/lib/content/labels";
import type { Verdict } from "@/lib/content/types";
import { dayOf, type Version } from "./parts";
import s from "./review.module.css";

/** What reviewers said, on every version. */
export function Comments({ versions }: { versions: Version[] }) {
  const all = versions.flatMap((v) => v.reviews.map((r) => ({ ...r, number: v.number })));
  if (all.length === 0) return null;
  return (
    <Section title={UI.comments} count={all.length}>
      <ul className={f.lines}>
        {all.map((r, i) => (
          <li key={i} className={s.item}>
            <p><strong className={f.strong}>{r.reviewerName}</strong> <span className={s.verdict} data-v={r.verdict}>{(VERDICT_LABEL[r.verdict as Verdict] ?? r.verdict).toLowerCase()}</span></p>
            {r.comment && <p className={f.pre}>{r.comment}</p>}
            <p className={f.muted}>{UI.version(r.number)}, {dayOf(r.at)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
