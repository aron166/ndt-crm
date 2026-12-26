"use client";
// Export tab section: downloads the queued members as a CSV for a cold-mail tool, then marks them exported.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { exportCampaignCsvAction, markExportedAction } from "@/app/actions/campaign-hub";
import { useCan } from "@/components/access/Access";
import { SectionHead } from "@/components/frame/SectionHead";
import f from "@/components/frame/form.module.css";

export function ExportPanel({ slug, queued }: { slug: string; queued: number }) {
  const router = useRouter();
  const canExport = useCan("records.export");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [ids, setIds] = useState<number[] | null>(null);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch { setError("Network error, try again"); } finally { setBusy(false); }
  }
  const download = () => run(async () => {
    setIds(null); setInfo(null);
    const res = await exportCampaignCsvAction(slug);
    if ("error" in res) { setError(res.error); return; }
    if (typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(new Blob([res.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url; a.download = `${slug}-export.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    }
    setIds(res.memberIds);
    setInfo(`Members in the file: ${res.memberIds.length}. Left out with no email address: ${res.skippedNoEmail}.`);
  });
  const mark = () => run(async () => {
    const res = await markExportedAction(slug, ids ?? []);
    if ("error" in res) { setError(res.error); return; }
    setIds(null);
    setInfo(`Members marked: ${res.marked}. The CRM will not email them.`);
    router.refresh();
  });

  if (!canExport) return <p className={f.hint}>Your role cannot download lists. Ask an admin.</p>;
  return (
    <div role="group" aria-label="Export">
      <SectionHead title="Export to a cold mail tool" level={3} />
      <p className={f.hint}>Only members still ready go into the file. Once marked, the CRM sends them nothing and the cold mail tool takes over.</p>
      <div className={f.form}>
        <div className={f.actions}>
          <button type="button" className="btn" onClick={download} disabled={busy}>Download CSV</button>
          {ids && ids.length > 0 && <button type="button" className="btn" onClick={mark} disabled={busy}>{`Mark as exported (${ids.length})`}</button>}
        </div>
        {info && <p className={f.ok}>{info}</p>}
        {error && <p className={f.error} role="alert">{error}</p>}
      </div>
    </div>
  );
}
