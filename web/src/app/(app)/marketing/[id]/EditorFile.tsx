import { X } from "lucide-react";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import s from "./review.module.css";

/** One file or link of the version being written. */
export function EditorFile({ name, src, caption, onCaption, status, failed, onRemove }: {
  name: string; /** A small picture of it. */ src?: string; caption?: string; onCaption?: (caption: string) => void; status?: string; failed?: boolean; onRemove?: () => void;
}) {
  return (
    <li className={f.line}>
      <span className={s.fileName}>
        {/* eslint-disable-next-line @next/next/no-img-element -- signed addresses, any size */}
        {src && <img src={src} alt="" />}
        {name}
      </span>
      {onCaption && <input className={`input-ds ${s.caption}`} aria-label={`Caption of ${name}`} placeholder="Caption" value={caption} onChange={(e) => onCaption(e.target.value)} />}
      {status && <span className={failed ? f.error : f.muted} role="status">{status}</span>}
      {onRemove && <button type="button" className="btn ghost sm icon" aria-label={`${UI.removeFile} ${name}`} onClick={onRemove}><X aria-hidden /></button>}
    </li>
  );
}
