import type { Metadata } from "next";
import { db } from "@/lib/db";
import { LeadStatusSetupClient } from "./LeadStatusSetupClient";
import { QualificationQuestionsClient } from "./QualificationQuestionsClient";
import { ScriptVariantsClient } from "./ScriptVariantsClient";
import { TechnologyWords } from "./TechnologyWords";
import { getQuestionModel, getRawScriptVariants } from "@/lib/leads/queries";
import { getIntroMaterialUrl } from "@/lib/leads/intro";
import { getScriptStats } from "@/lib/leads/script-stats";
import { getTechnologyWordCounts } from "@/lib/leads/technology-words";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { currentTenantId } from "@/lib/access/current";
import { SettingsFields, SettingsNote } from "@/components/access/Access";
import m from "./setup.module.css";

export const metadata: Metadata = { title: "Stages and questions" };

export default async function LeadStatusSetupPage() {
  const tenantId = await currentTenantId();
  const [statuses, questionModel, introUrl, scriptVariants] = await Promise.all([
    db.leadStatus.findMany({
      where: { tenantId },
      orderBy: { position: "asc" },
    }),
    getQuestionModel(tenantId),
    getIntroMaterialUrl(tenantId),
    // RAW (unresolved) variants — this page edits stored scripts, not the
    // live-resolved ones (that would overwrite a linked variant's stored body
    // with an empty fallback the moment its content item goes missing).
    getRawScriptVariants(tenantId),
  ]);
  // Stats only key off `key`, so the raw list is fine here too — no need for
  // the live-resolved bodies just to look up call outcomes.
  const scriptStats = await getScriptStats(tenantId, scriptVariants);
  const technologyWords = await getTechnologyWordCounts(tenantId);

  return (
    <>
      <PageHeader at="/leads" record="Stages and questions" back="/leads?view=board" />
      <Sheet>
        <Columns label="Scripts and words" sideWidth={440} side={
          <div className={m.parts}>
            <SettingsFields><ScriptVariantsClient variants={scriptVariants} stats={scriptStats} /></SettingsFields>
            <TechnologyWords words={technologyWords} />
          </div>
        }>
          <div className={m.parts}>
            <SettingsNote />
            <SettingsFields><LeadStatusSetupClient statuses={statuses} /></SettingsFields>
            <QualificationQuestionsClient questions={questionModel.questions} sets={questionModel.sets} introUrl={introUrl} />
          </div>
        </Columns>
      </Sheet>
    </>
  );
}
