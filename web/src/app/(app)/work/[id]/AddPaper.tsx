"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { requestPaperUpload, savePaper } from "@/app/actions/work-papers";
import { createClient } from "@/lib/supabase/client";
import { useBusy } from "@/lib/use-busy";
import { isPaper, PAPER_BUCKET, PAPER_MIME, PAPER_WRONG } from "@/lib/work/papers";
import s from "./add-paper.module.css";

const FAILED = "The file did not arrive. Try again.";

/** The signed paper from the desk or straight from the phone camera. */
export function AddPaper({ workId }: { workId: number }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useBusy();

  function add(file: File) {
    setError(null);
    if (!isPaper(file.type, file.size)) { setError(PAPER_WRONG); return; }
    run(async () => {
      try {
        const to = await requestPaperUpload(workId, { name: file.name, type: file.type, size: file.size });
        if ("error" in to) { setError(to.error); return; }
        const sent = await supabase.storage.from(PAPER_BUCKET).uploadToSignedUrl(to.path, to.token, file);
        if (sent.error) { setError(FAILED); return; }
        const res = await savePaper(workId, to.path);
        if ("error" in res) { setError(res.error); return; }
        router.refresh();
      } catch { setError(FAILED); }
    });
  }

  return (
    <>
      <label className={`btn-text ${s.add}`} aria-busy={pending || undefined}>
        {pending ? "Sending…" : "Add a photo or PDF"}
        <input type="file" className="sr-only" accept={PAPER_MIME.join(",")} disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />
      </label>
      {error && <span role="alert" className={s.error}>{error}</span>}
    </>
  );
}
