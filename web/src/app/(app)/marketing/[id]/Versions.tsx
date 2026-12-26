import { Section } from "@/components/frame/Section";
import { AUTHOR_LABEL, UI } from "@/lib/content/labels";
import type { ReviewPageData } from "@/lib/content/queries";
import { dayOf, type Version } from "./parts";
import s from "./review.module.css";

/** Every version, newest first. One press shows it on the left. */
export function Versions({ item, versions, viewedId, onView }: { item: ReviewPageData["item"]; versions: Version[]; viewedId: number | null; onView: (id: number) => void }) {
  return (
    <Section title={UI.versions} count={versions.length}>
      <ul className={s.versions}>
        {versions.map((v) => {
          const marks = [v.id === item.currentVersionId && "newest", v.id === item.liveVersionId && "live"].filter(Boolean).join(", ");
          const by = v.authorName ?? v.authorApp;
          return (
            <li key={v.id}>
              <button type="button" className={s.version} aria-pressed={v.id === viewedId} onClick={() => onView(v.id)}>
                <span><strong>{UI.version(v.number)}</strong>{marks && `, ${marks}`}</span>
                <span className={s.quiet}>{AUTHOR_LABEL[v.authorType] ?? v.authorType}{by ? `, ${by}` : ""}, {dayOf(v.createdAt)}</span>
                {v.selfScore !== null && <span className={s.quiet}>{UI.selfScore(Math.round(v.selfScore * 100))}</span>}
                {v.selfNote && <span className={s.quiet}>{v.selfNote}</span>}
                {v.changeNote && <span className={s.quiet}>{v.changeNote}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
