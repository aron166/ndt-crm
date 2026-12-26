import { Section } from "@/components/frame/Section";
import { readDossier, safeHttpUrl, sortDossierItems } from "@/lib/enrichment/dossier";
import { formatDate } from "@/lib/utils";
import s from "./dossier.module.css";

/** What was read about them before a call: something to talk about, what is known, and where it is from. */
export function DossierTab({ enrichment, closenessScore, enrichmentUpdatedAt }: { enrichment: unknown; closenessScore: number | null; enrichmentUpdatedAt: string | Date | null }) {
  const d = readDossier(enrichment), talk = d?.apropo ?? [], items = sortDossierItems(d?.items ?? []), sources = d?.sources ?? [];
  return (
    <Section title="Background" count={[closenessScore != null && `closeness ${closenessScore}`, enrichmentUpdatedAt && `read on ${formatDate(enrichmentUpdatedAt)}`].filter(Boolean).join(", ")}>
      <div className={s.text}>
        {talk.map((line) => <p key={line} className={s.talk}>{line}</p>)}
        {d?.summary && <p>{d.summary}</p>}
        {items.map((x, i) => {
          const href = safeHttpUrl(x.url);
          return (
            <p key={i}>
              <strong>{x.title}</strong>{x.date && ` ${x.date}`}
              {x.detail && <><br />{x.detail}</>}
              {(x.source || href) && <><br />{href ? <a href={href} target="_blank" rel="noreferrer">{x.source || href}</a> : x.source}</>}
            </p>
          );
        })}
        {sources.length > 0 && <p>From: {sources.join(", ")}</p>}
        {talk.length + items.length + sources.length === 0 && !d?.summary && <p>Nothing written yet.</p>}
      </div>
    </Section>
  );
}
