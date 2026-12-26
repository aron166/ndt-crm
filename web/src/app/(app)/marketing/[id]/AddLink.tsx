"use client";

import { useState } from "react";
import { Field } from "@/components/frame/Field";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import { isHttpUrl } from "./parts";

export function AddLink({ onAdd, onCancel }: { onAdd: (link: { url: string; caption: string }) => void; onCancel: () => void }) {
  const [url, setUrl] = useState("");
  const [caption, setCaption] = useState("");
  return (
    <div className={f.form} role="group" aria-label={UI.addLink}>
      <div className={f.grid}>
        <Field label="Address"><input className="input-ds" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus /></Field>
        <Field label="Caption"><input className="input-ds" value={caption} onChange={(e) => setCaption(e.target.value)} /></Field>
      </div>
      <div className={f.actions}>
        <button type="button" className="btn" disabled={!isHttpUrl(url)} onClick={() => onAdd({ url: url.trim(), caption: caption.trim() })}>{UI.addLink}</button>
        <button type="button" className="btn" onClick={onCancel}>{UI.cancel}</button>
      </div>
    </div>
  );
}
