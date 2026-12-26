import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getActor } from "@/lib/actor";
import { db } from "@/lib/db";
import { getPatchnotes } from "@/lib/patchnotes/github";
import { PATCH_UI } from "@/lib/patchnotes/labels";
import type { PatchState } from "@/lib/patchnotes/repos";
import { Empty } from "@/components/frame/Empty";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { TryAgain } from "@/components/frame/TryAgain";
import f from "@/components/frame/form.module.css";
import { RepoSection } from "./RepoSection";
import { currentTenantId } from "@/lib/access/current";

export const dynamic = "force-dynamic";

export const metadata = { title: "What's new" };

export default async function PatchnotesPage() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) notFound();

  const [data, marks] = await Promise.all([
    getPatchnotes(),
    db.patchTestMark.findMany({ where: { tenantId, userId }, select: { repo: true, prNumber: true, stepIndex: true, state: true } }),
  ]);
  const byPr = new Map<string, Record<number, PatchState>>();
  for (const mark of marks) {
    const prKey = `${mark.repo}#${mark.prNumber}`;
    const rec = byPr.get(prKey) ?? {};
    rec[mark.stepIndex] = mark.state as PatchState;
    byPr.set(prKey, rec);
  }

  const nothing = (what: ReactNode) => <><PageHeader at="/patchnotes" /><Sheet>{what}</Sheet></>;
  if (!data.configured) return nothing(<Empty>{PATCH_UI.notConnected}</Empty>);
  const read = data.repos.filter((r) => r.merged.length + r.backlog.length + r.decisionAron.length > 0 || !data.errors.some((e) => e.startsWith(`${r.repo}:`)));
  if (read.length === 0) return nothing(<Empty action={<TryAgain />}>{PATCH_UI.failed}</Empty>);

  return (
    <>
      <PageHeader at="/patchnotes" />
      <Sheet narrow>
        {read.map((r) => <RepoSection key={r.repo} r={r} marks={byPr} />)}
        {data.errors.length > 0 && <div className={f.form}><p className={f.text}>{PATCH_UI.someFailed}</p><div className={f.actions}><TryAgain /></div></div>}
      </Sheet>
    </>
  );
}
