"use client";

import { useState } from "react";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { AUTHOR_LABEL, UI } from "@/lib/content/labels";
import { Markdown } from "@/lib/content/markdown";
import { Changes } from "./Changes";
import { Files } from "./Files";
import { dayOf, type Version } from "./parts";
import s from "./review.module.css";

/** One version to read: its text, its files, and what changed since the one before. */
export function Reading({ version, before, signedUrls, newest, onNewest, onEdit, writing, onBack }: {
  version: Version; before: Version | null; signedUrls: Record<string, string>;
  /** Set while an older version is open. */
  newest: Version | null; onNewest: () => void; onEdit?: () => void;
  /** Something is half written: in the editor behind this page (then `onBack` leads there), or kept from before. */
  writing: boolean; onBack?: () => void;
}) {
  const [changes, setChanges] = useState(false);
  return (
    <Section title={UI.version(version.number)} count={`${AUTHOR_LABEL[version.authorType] ?? version.authorType}, ${dayOf(version.createdAt)}`} action={
      <span className={f.actions}>
        {before && <button type="button" className="btn-text" aria-expanded={changes} onClick={() => setChanges((x) => !x)}>{changes ? UI.hideDiff : "Show changes"}</button>}
        {newest && !onBack && <button type="button" className="btn-text" onClick={onNewest}>Go to version {newest.number}</button>}
        {onEdit && <button type="button" className="btn-text" onClick={onEdit}>{writing ? "Go on editing" : UI.edit}</button>}
        {onBack && <button type="button" className="btn-text" onClick={onBack}>Back to editing</button>}
      </span>
    }>
      {changes && before ? <Changes before={before.body} after={version.body} /> : <Markdown source={version.body} className={s.body} />}
      <Files assets={version.assets} signedUrls={signedUrls} />
    </Section>
  );
}
