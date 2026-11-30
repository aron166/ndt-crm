-- Corvid CRM plug (2026-11-30). Additive only: one nullable column, one new table, no data change.
-- interactions.actor_agent_id: the app key slug behind an activity written through POST /api/activities.
-- deal_stage_proposals: an app proposes a deal stage move, a CRM user accepts or rejects it.
-- Rollback (no other code reads these):
--   DROP TABLE "deal_stage_proposals";
--   ALTER TABLE "interactions" DROP COLUMN "actor_agent_id";
ALTER TABLE "interactions" ADD COLUMN IF NOT EXISTS "actor_agent_id" TEXT;

CREATE TABLE "deal_stage_proposals" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "deal_id" INTEGER NOT NULL,
    "from_stage_id" INTEGER,
    "to_stage_id" INTEGER NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "proposed_by" TEXT NOT NULL,
    "external_id" TEXT,
    "decided_by_id" INTEGER,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "deal_stage_proposals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "deal_stage_proposals_status_check" CHECK ("status" IN ('pending', 'accepted', 'rejected')),
    CONSTRAINT "deal_stage_proposals_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "deal_stage_proposals_deal_id_fkey" FOREIGN KEY ("deal_id") REFERENCES "deals"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "deal_stage_proposals_to_stage_id_fkey" FOREIGN KEY ("to_stage_id") REFERENCES "pipeline_stages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "deal_stage_proposals_tenant_id_status_created_at_idx" ON "deal_stage_proposals"("tenant_id", "status", "created_at");
CREATE INDEX "deal_stage_proposals_tenant_id_deal_id_idx" ON "deal_stage_proposals"("tenant_id", "deal_id");
-- One pending proposal per deal and target stage: a repeat answers with the existing one.
CREATE UNIQUE INDEX "deal_stage_proposals_one_pending" ON "deal_stage_proposals"("tenant_id", "deal_id", "to_stage_id") WHERE "status" = 'pending';
-- The proposer's own id is idempotent per tenant and proposer.
CREATE UNIQUE INDEX "deal_stage_proposals_external_id_key" ON "deal_stage_proposals"("tenant_id", "proposed_by", "external_id") WHERE "external_id" IS NOT NULL;
