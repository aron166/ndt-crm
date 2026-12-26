import { notFound } from "next/navigation";
import { getActor } from "@/lib/actor";
import { db } from "@/lib/db";
import { getPatchnotes } from "@/lib/patchnotes/github";
import { PATCH_UI } from "@/lib/patchnotes/labels";
import type { PatchState } from "@/lib/patchnotes/repos";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Section } from "@/components/frame/Section";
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

  return (
    <>
      <PageHeader at="/patchnotes" />
      <Sheet narrow>
        {!data.configured ? <p className={f.text}>{PATCH_UI.noToken}</p> : <>
          {data.repos.filter((r) => r.merged.length + r.backlog.length + r.decisionAron.length > 0 || !data.errors.some((e) => e.startsWith(`${r.repo}:`))).map((r) => <RepoSection key={r.repo} r={r} marks={byPr} />)}
          {/* Each repository is asked three times: the same answer is said once. */}
          {data.errors.length > 0 && <Section title={PATCH_UI.errors}><p className={f.hint}>{[...new Set(data.errors)].join(", ")}</p></Section>}
        </>}
      </Sheet>
    </>
  );
}
