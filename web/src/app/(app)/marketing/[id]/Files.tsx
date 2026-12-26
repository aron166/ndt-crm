"use client";

import { useState } from "react";
import { FileText, Link2 } from "lucide-react";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import { Lightbox } from "./Lightbox";
import { assetHref, fileNameOf, type Asset } from "./parts";
import s from "./review.module.css";

/** Pictures and videos of a version as they are, other files and links as a line. */
export function Files({ assets, signedUrls }: { assets: Asset[]; signedUrls: Record<string, string> }) {
  const [large, setLarge] = useState<{ src: string; alt: string } | null>(null);
  const shown = assets.flatMap((a) => { const href = assetHref(a, signedUrls); return href ? [{ a, href }] : []; });
  if (shown.length === 0) return null;
  return (
    <div className={s.files}>
      {shown.map(({ a, href }) => {
        if (a.kind === "image") return (
          <figure key={a.id}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed addresses, any size */}
            <button type="button" className={s.picture} aria-label={`Show ${a.caption || "the picture"} large`} onClick={() => setLarge({ src: href, alt: a.caption ?? "" })}><img src={href} alt={a.caption ?? ""} /></button>
            {a.caption && <figcaption>{a.caption}</figcaption>}
          </figure>
        );
        if (a.kind === "video") return <figure key={a.id}><video controls preload="metadata" src={href} />{a.caption && <figcaption>{a.caption}</figcaption>}</figure>;
        const link = a.kind === "link";
        return (
          <p key={a.id} className={s.file}>
            {link ? <Link2 size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
            <a href={href} target="_blank" rel="noopener noreferrer" className={f.link}>{a.caption || (a.storagePath ? fileNameOf(a.storagePath) : link ? href : "Open")}</a>
            {!link && <a href={href} download className="btn-text">{UI.download}</a>}
          </p>
        );
      })}
      {large && <Lightbox {...large} onClose={() => setLarge(null)} />}
    </div>
  );
}
