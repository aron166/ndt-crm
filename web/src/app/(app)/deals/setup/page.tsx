import { db } from "@/lib/db";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PipelineSetupClient } from "./PipelineSetupClient";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import { serializeDates } from "@/lib/serialize";
import { currentTenantId } from "@/lib/access/current";
import { SettingsGate } from "@/components/access/Access";

export default async function PipelineSetupPage() {
  const tenantId = await currentTenantId();
  const pipelines = await db.pipeline.findMany({
    where: { tenantId },
    include: {
      stages: { orderBy: { position: "asc" } },
      customFields: { orderBy: { position: "asc" } },
    },
    orderBy: { position: "asc" },
  });

  return (
    <div className="mount" style={{ maxWidth: 720 }}>
      <Link href="/deals" className={k.back}>
        <ArrowLeft style={{ width: 14, height: 14 }} />
        Back to jobs
      </Link>

      <PageHeader title="Pipeline setup" help="Pipelines, stages and probabilities." />

      <SettingsGate><PipelineSetupClient pipelines={serializeDates(pipelines)} /></SettingsGate>
    </div>
  );
}
