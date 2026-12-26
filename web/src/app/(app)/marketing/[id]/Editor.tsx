"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { saveContentVersion } from "@/app/actions/content";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";
import { AddLink } from "./AddLink";
import { EditorFile } from "./EditorFile";
import { fileNameOf, type Version } from "./parts";
import { useUploads } from "./use-uploads";
import s from "./review.module.css";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,application/pdf";

/** The newest version as a form: its text, its files, and a word on what changed. Saving makes the next version. */
export function Editor({ itemId, current, signedUrls, onDone }: { itemId: number; current: Version; signedUrls: Record<string, string>; onDone: () => void }) {
  const router = useRouter();
  const [busy, start] = useBusy();
  const [body, setBody] = useState(current.body);
  const [note, setNote] = useState("");
  const [keep, setKeep] = useState(() => current.assets.map((a) => a.id));
  const [links, setLinks] = useState<{ url: string; caption: string }[]>([]);
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = useUploads(itemId);
  const uploading = files.going.some((x) => !x.failed);

  function save() {
    if (!confirm(UI.resetWarning)) return;
    setError(null);
    start(async () => {
      const caption = (c: string) => c.trim() || undefined;
      try {
        const res = await saveContentVersion({
          itemId, basedOnVersionId: current.id, body, changeNote: note.trim() || undefined, keepAssetIds: keep,
          uploads: files.uploads.map((u) => ({ path: u.path, caption: caption(u.caption) })), links: links.map((l) => ({ url: l.url, caption: caption(l.caption) })),
        });
        if (!res.ok) return setError(res.error);
        // A version that breaks a rule is saved, but goes back to the AI queue: said before the page moves on.
        if (res.violations.length > 0) window.alert(`${UI.ruleViolations} ${res.violations.map((v) => en(v.message)).join(" ")}`);
        onDone();
        router.refresh();
      } catch {
        setError("Something went wrong. Try again.");
      }
    });
  }

  const kept = current.assets.filter((a) => keep.includes(a.id));
  return (
    <Section title={`${UI.edit} version ${current.number}`}>
      <div className={f.form}>
        <Field label="Text"><textarea className={`input-ds ${s.write}`} rows={20} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <div className={f.field}>
          <span className={f.label}>{UI.files}</span>
          {(kept.length > 0 || files.uploads.length > 0 || links.length > 0 || files.going.length > 0) && (
            <ul className={f.lines}>
              {kept.map((a) => <EditorFile key={a.id} name={a.caption || (a.storagePath ? fileNameOf(a.storagePath) : a.url)} src={a.kind === "image" ? signedUrls[a.storagePath ?? ""] : undefined} onRemove={() => setKeep((all) => all.filter((x) => x !== a.id))} />)}
              {files.uploads.map((u) => <EditorFile key={u.path} name={u.name} caption={u.caption} onCaption={(c) => files.caption(u.path, c)} onRemove={() => files.remove(u.path)} />)}
              {links.map((l, i) => <EditorFile key={`${i}-${l.url}`} name={l.caption || l.url} onRemove={() => setLinks((all) => all.filter((_, j) => j !== i))} />)}
              {files.going.map((x) => <EditorFile key={x.id} name={x.name} status={x.status} failed={x.failed} onRemove={x.failed ? () => files.dismiss(x.id) : undefined} />)}
            </ul>
          )}
          <div className={f.actions}>
            <label className={`btn ${s.pick}`}>{UI.addFile}<input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { files.add(Array.from(e.target.files ?? [])); e.target.value = ""; }} /></label>
            {!linking && <button type="button" className="btn" onClick={() => setLinking(true)}>{UI.addLink}</button>}
          </div>
        </div>
        {linking && <AddLink onAdd={(l) => { setLinks((all) => [...all, l]); setLinking(false); }} onCancel={() => setLinking(false)} />}
        <Field label={UI.changeNote}><input className="input-ds" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {error && <p className={f.error} role="alert">{error} <button type="button" className="btn-text" onClick={() => router.refresh()}>Refresh</button></p>}
        <div className={f.actions}>
          <button type="button" className="btn primary" disabled={busy || !body.trim() || uploading} onClick={save}>{UI.saveAsVersion}</button>
          <button type="button" className="btn" disabled={busy} onClick={onDone}>{UI.cancel}</button>
          <span className={f.muted}>{UI.resetWarning}</span>
        </div>
      </div>
    </Section>
  );
}
