import { db } from "@/lib/db";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LeadStatusSetupClient } from "./LeadStatusSetupClient";
import { QualificationQuestionsClient } from "./QualificationQuestionsClient";
import { ScriptVariantsClient } from "./ScriptVariantsClient";
import { TechnologyWordsClient } from "./TechnologyWordsClient";
import { getQuestionModel, getRawScriptVariants } from "@/lib/leads/queries";
import { getIntroMaterialUrl } from "@/lib/leads/intro";
import { getScriptStats } from "@/lib/leads/script-stats";
import { getTechnologyWordCounts } from "@/lib/leads/technology-words";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { currentTenantId } from "@/lib/access/current";
import { SettingsFields, SettingsNote } from "@/components/access/Access";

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
    <div className="mount">
      <Link href="/leads?view=board" className={k.back}>
        <ArrowLeft style={{ width: 14, height: 14 }} />
Back to leads
      </Link>

      <PageHeader
        title="Sales stages"
        help="Columns of the sales board. Drag to reorder; mark the first column, where new ones arrive."
      />

      <SettingsNote />
      <SettingsFields><LeadStatusSetupClient statuses={statuses} /></SettingsFields>
      <QualificationQuestionsClient questions={questionModel.questions} sets={questionModel.sets} introUrl={introUrl} />
      <SettingsFields>
        <ScriptVariantsClient variants={scriptVariants} stats={scriptStats} />
        <TechnologyWordsClient words={technologyWords} />
      </SettingsFields>
    </div>
  );
}
