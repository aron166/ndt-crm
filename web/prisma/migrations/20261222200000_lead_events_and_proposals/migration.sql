-- CRM rebuild step 2 (2026-12-22). Additive only: two new tables and triggers, no existing row or column changes.
--
-- lead_events: everything that happens to a lead, append-only. Written by TRIGGERS, not by the app: 27 places in the code
-- change a lead, and the next one would forget. No foreign keys on purpose, so the history outlives a deleted lead.
-- Personal and free text is never copied here (rows cannot be erased): such a field is logged as "changed", without its value.
-- Who did it: the app sets crm.user_id / crm.agent for the transaction (lib/leads/actor-stamp.ts). Not set = unknown, still logged.
--
-- lead_proposals: an integration may only PROPOSE closing a lead, a person decides (Áron, 2026-12-22).
--
-- Order: run this BEFORE the code that uses it goes live (the old code does not notice it).
-- Rollback: put the old code back FIRST (the lead page and the lead table read both tables), then:
--   DROP TRIGGER "leads_log" ON "leads"; DROP TRIGGER "interactions_log" ON "interactions"; DROP TRIGGER "quotes_log" ON "quotes";
--   DROP TRIGGER "lead_documents_log" ON "lead_documents"; DROP TRIGGER "tasks_log" ON "tasks"; DROP TRIGGER "lead_status_history_log" ON "lead_status_history";
--   DROP TABLE "lead_events"; DROP TABLE "lead_proposals";
--   DROP FUNCTION "log_lead_change"(); DROP FUNCTION "log_lead_related"(); DROP FUNCTION "lead_events_append_only"();
--   DROP FUNCTION "add_lead_event"(INTEGER, INTEGER, TEXT, TEXT, INTEGER, JSONB, TIMESTAMP, INTEGER, TEXT); DROP FUNCTION "lead_event_value"(INTEGER, TEXT, TEXT);

SET lock_timeout = '5s'; -- rather fail and be run again than queue every lead write behind it

CREATE TABLE "lead_events" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "lead_id" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_table" TEXT NOT NULL,
    "ref_id" INTEGER NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}',
    "actor_user_id" INTEGER,
    "actor_agent_id" TEXT,
    "at" TIMESTAMP(3) NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "backfilled" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "lead_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_events_kind_check" CHECK ("kind" IN ('created', 'changed', 'deleted', 'stage', 'touch', 'offer', 'document', 'visit'))
);
CREATE INDEX "lead_events_tenant_id_lead_id_at_idx" ON "lead_events"("tenant_id", "lead_id", "at");
CREATE INDEX "lead_events_tenant_id_kind_at_idx" ON "lead_events"("tenant_id", "kind", "at");
ALTER TABLE "lead_events" ENABLE ROW LEVEL SECURITY; -- no policy: only the owner role (the app server) reads it

CREATE TABLE "lead_proposals" (
    "id" SERIAL NOT NULL,
    "tenant_id" INTEGER NOT NULL,
    "lead_id" INTEGER NOT NULL,
    "to_status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "proposed_by" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "note" TEXT, -- why, in the caller's words; may be personal, goes with the lead when it is deleted
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_by_id" INTEGER,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lead_proposals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lead_proposals_status_check" CHECK ("status" IN ('pending', 'accepted', 'rejected', 'superseded')),
    CONSTRAINT "lead_proposals_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lead_proposals_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "lead_proposals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "lead_proposals_tenant_id_lead_id_status_idx" ON "lead_proposals"("tenant_id", "lead_id", "status");
-- The same signal seen again by the next sync is the same proposal, also after a person said no to it.
CREATE UNIQUE INDEX "lead_proposals_external_id_key" ON "lead_proposals"("tenant_id", "lead_id", "proposed_by", "external_id");
ALTER TABLE "lead_proposals" ENABLE ROW LEVEL SECURITY;

-- Fields that look like codes but can hold what somebody typed or a URL carried: the value is kept only when it is a known code
-- (lists checked against the app by lead-event-codes.test.ts), otherwise {} = "there is one, look at the lead".
CREATE FUNCTION "lead_event_value"(t INTEGER, k TEXT, v TEXT) RETURNS JSONB AS $$
  SELECT CASE WHEN v IS NULL THEN 'null'::jsonb
    WHEN CASE k
      WHEN 'campaign' THEN EXISTS (SELECT 1 FROM "campaigns" c WHERE c."tenant_id" = t AND c."slug" = v)
      WHEN 'source' THEN v = ANY (ARRAY['explee', 'cold_email', 'corvid', 'web', 'web_form', 'landing', 'telefon', 'phone', 'meta', 'facebook', 'google', 'referral', 'manual', 'e-mail', 'személyes', 'egyéb'])
      WHEN 'lost_reason' THEN v = ANY (ARRAY['unqualified', 'not_our_service', 'offer_declined', 'unreachable', 'price', 'chose_competitor', 'project_cancelled', 'other', 'no_need', 'invalid_contact', 'did_in_house', 'bought_machine_elsewhere'])
      ELSE false END THEN to_jsonb(v)
    ELSE '{}'::jsonb END;
$$ LANGUAGE sql STABLE SET search_path FROM CURRENT;

CREATE FUNCTION "add_lead_event"(t INTEGER, l INTEGER, k TEXT, tab TEXT, ref INTEGER, ch JSONB, happened TIMESTAMP, usr INTEGER, agent TEXT) RETURNS void AS $$
  INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "actor_user_id", "actor_agent_id", "at")
  VALUES (t, l, k, tab, ref, COALESCE(ch, '{}'),
    COALESCE(usr, NULLIF(current_setting('crm.user_id', true), '')::INTEGER),
    COALESCE(agent, NULLIF(current_setting('crm.agent', true), '')),
    COALESCE(happened, CURRENT_TIMESTAMP));
$$ LANGUAGE sql SET search_path FROM CURRENT;

CREATE FUNCTION "log_lead_change"() RETURNS trigger AS $$
DECLARE
  -- Values kept: codes, ids, dates and money. Everything else is only named.
  plain CONSTANT TEXT[] := ARRAY['status', 'outcome', 'source', 'source_app', 'channel', 'campaign', 'assigned_to_id', 'company_id', 'contact_id',
    'estimated_value', 'next_due', 'lost_reason', 'tier', 'offer_type', 'buyer_type', 'intent', 'attempts', 'recall_date', 'converted_deal_id'];
  typed CONSTANT TEXT[] := ARRAY['source', 'campaign', 'lost_reason']; -- see lead_event_value
  noise CONSTANT TEXT[] := ARRAY['updated_at', 'status_entered_at'];
  ch JSONB;
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "add_lead_event"(OLD."tenant_id", OLD."id", 'deleted', 'leads', OLD."id", jsonb_build_object('status', OLD."status", 'outcome', OLD."outcome"), NULL, NULL, NULL);
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM "add_lead_event"(NEW."tenant_id", NEW."id", 'created', 'leads', NEW."id", jsonb_build_object('source', "lead_event_value"(NEW."tenant_id", 'source', NEW."source"), 'source_app', NEW."source_app",
      'channel', NEW."channel", -- Explee's campaigns are not ours by slug, but their name comes from its own list, not from a person or a URL.
      'campaign', CASE WHEN NEW."source_app" = 'explee' THEN to_jsonb(NEW."campaign") ELSE "lead_event_value"(NEW."tenant_id", 'campaign', NEW."campaign") END, 'status', NEW."status", 'assigned_to_id', NEW."assigned_to_id"), NULL, NULL, NULL);
    RETURN NULL;
  END IF;
  SELECT jsonb_object_agg(n.key, CASE WHEN n.key = ANY (plain) AND NOT (n.key = ANY (typed)
      AND '{}'::jsonb IN ("lead_event_value"(NEW."tenant_id", n.key, o.value #>> '{}'), "lead_event_value"(NEW."tenant_id", n.key, n.value #>> '{}')))
    THEN jsonb_build_object('from', o.value, 'to', n.value) ELSE '{}'::jsonb END)
    INTO ch
    FROM jsonb_each(to_jsonb(NEW)) n JOIN jsonb_each(to_jsonb(OLD)) o USING (key)
    WHERE n.key <> ALL (noise)
      -- Explee stamps the time of every sync into custom_fields: that alone is not a change.
      AND CASE WHEN n.key = 'custom_fields' AND jsonb_typeof(n.value) = 'object' AND jsonb_typeof(o.value) = 'object'
        THEN (n.value #- '{explee,syncedAt}') IS DISTINCT FROM (o.value #- '{explee,syncedAt}')
        ELSE n.value IS DISTINCT FROM o.value END;
  IF ch IS NOT NULL THEN
    PERFORM "add_lead_event"(NEW."tenant_id", NEW."id", 'changed', 'leads', NEW."id", ch, NULL, NULL, NULL);
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;

-- Calls, mails, stage moves, offers, papers and visits. jsonb lets one function serve tables with different columns.
CREATE FUNCTION "log_lead_related"() RETURNS trigger AS $$
DECLARE
  n JSONB := to_jsonb(NEW);
  o JSONB := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  linked BOOLEAN; -- the row belongs to this lead only from now on
BEGIN
  IF n->>'lead_id' IS NULL THEN RETURN NULL; END IF;
  linked := o IS NULL OR (o->'lead_id') IS DISTINCT FROM (n->'lead_id');
  IF TG_TABLE_NAME = 'interactions' THEN
    IF linked THEN
      PERFORM "add_lead_event"(NEW."tenant_id", NEW."lead_id", 'touch', 'interactions', NEW."id", jsonb_build_object('type', n->'type', 'direction', n->'direction',
        'outcome', n->'outcome', 'call_type', n->'call_type'), (n->>'occurred_at')::TIMESTAMP, (n->>'user_id')::INTEGER, n->>'actor_agent_id');
    END IF;
  ELSIF TG_TABLE_NAME = 'lead_status_history' THEN
    PERFORM "add_lead_event"(NEW."tenant_id", NEW."lead_id", 'stage', 'lead_status_history', NEW."id", jsonb_build_object('event', n->'event', 'from', n->'from_status', 'to', n->'to_status'),
      (n->>'at')::TIMESTAMP, (n->>'actor_user_id')::INTEGER, n->>'actor_agent_id');
  ELSIF TG_TABLE_NAME = 'quotes' THEN
    IF linked OR (o->'status') IS DISTINCT FROM (n->'status') OR (o->'net_amount') IS DISTINCT FROM (n->'net_amount') THEN
      PERFORM "add_lead_event"(NEW."tenant_id", NEW."lead_id", 'offer', 'quotes', NEW."id", jsonb_build_object('number', n->'quote_number', 'net', n->'net_amount',
        'status', jsonb_build_object('from', o->'status', 'to', n->'status')), NULL, NULL, NULL);
    END IF;
  ELSIF TG_TABLE_NAME = 'lead_documents' THEN
    PERFORM "add_lead_event"(NEW."tenant_id", NEW."lead_id", 'document', 'lead_documents', NEW."id", jsonb_build_object('kind', n->'kind', 'number', n->'number'), NULL, (n->>'created_by_id')::INTEGER, NULL);
  ELSIF TG_TABLE_NAME = 'tasks' AND n->>'type' = 'meeting' THEN
    IF linked OR (o->'status') IS DISTINCT FROM (n->'status') OR (o->'starts_at') IS DISTINCT FROM (n->'starts_at') THEN
      PERFORM "add_lead_event"(NEW."tenant_id", NEW."lead_id", 'visit', 'tasks', NEW."id", jsonb_build_object('kind', n->'booking_kind', 'starts_at', n->'starts_at', 'status', n->'status'), NULL, NULL, NULL);
    END IF;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE TRIGGER "leads_log" AFTER INSERT OR UPDATE OR DELETE ON "leads" FOR EACH ROW EXECUTE FUNCTION "log_lead_change"();
CREATE TRIGGER "interactions_log" AFTER INSERT OR UPDATE OF "lead_id" ON "interactions" FOR EACH ROW EXECUTE FUNCTION "log_lead_related"();
CREATE TRIGGER "lead_status_history_log" AFTER INSERT ON "lead_status_history" FOR EACH ROW EXECUTE FUNCTION "log_lead_related"();
CREATE TRIGGER "quotes_log" AFTER INSERT OR UPDATE ON "quotes" FOR EACH ROW EXECUTE FUNCTION "log_lead_related"();
CREATE TRIGGER "lead_documents_log" AFTER INSERT ON "lead_documents" FOR EACH ROW EXECUTE FUNCTION "log_lead_related"();
CREATE TRIGGER "tasks_log" AFTER INSERT OR UPDATE ON "tasks" FOR EACH ROW EXECUTE FUNCTION "log_lead_related"();

-- What we already know, so the list starts at the beginning. Field edits before today are only in audit_log.
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "at", "backfilled")
  SELECT "tenant_id", "id", 'created', 'leads', "id", jsonb_build_object('source', "lead_event_value"("tenant_id", 'source', "source"), 'source_app', "source_app", 'channel', "channel", 'campaign', CASE WHEN "source_app" = 'explee' THEN to_jsonb("campaign") ELSE "lead_event_value"("tenant_id", 'campaign', "campaign") END), "created_at", true FROM "leads";
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "actor_user_id", "actor_agent_id", "at", "backfilled")
  SELECT "tenant_id", "lead_id", 'stage', 'lead_status_history', "id", jsonb_build_object('event', "event", 'from', "from_status", 'to', "to_status"), "actor_user_id", "actor_agent_id", "at", true FROM "lead_status_history";
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "actor_user_id", "actor_agent_id", "at", "backfilled")
  SELECT "tenant_id", "lead_id", 'touch', 'interactions', "id", jsonb_build_object('type', "type", 'direction', "direction", 'outcome', "outcome", 'call_type', "call_type"), "user_id", "actor_agent_id", "occurred_at", true
  FROM "interactions" WHERE "lead_id" IS NOT NULL;
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "at", "backfilled")
  SELECT "tenant_id", "lead_id", 'offer', 'quotes', "id", jsonb_build_object('number', "quote_number", 'net', "net_amount", 'status', jsonb_build_object('from', NULL, 'to', "status")), COALESCE("accepted_at", "sent_at", "created_at"), true
  FROM "quotes" WHERE "lead_id" IS NOT NULL;
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "actor_user_id", "at", "backfilled")
  SELECT "tenant_id", "lead_id", 'document', 'lead_documents', "id", jsonb_build_object('kind', "kind", 'number', "number"), "created_by_id", "created_at", true FROM "lead_documents";
INSERT INTO "lead_events" ("tenant_id", "lead_id", "kind", "ref_table", "ref_id", "changes", "at", "backfilled")
  SELECT "tenant_id", "lead_id", 'visit', 'tasks', "id", jsonb_build_object('kind', "booking_kind", 'starts_at', "starts_at", 'status', "status"), "created_at", true FROM "tasks" WHERE "lead_id" IS NOT NULL AND "type" = 'meeting';

-- Last: from here on nobody rewrites history.
CREATE FUNCTION "lead_events_append_only"() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'lead_events is append-only'; END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE TRIGGER "lead_events_no_rewrite" BEFORE UPDATE OR DELETE ON "lead_events" FOR EACH ROW EXECUTE FUNCTION "lead_events_append_only"();

RESET lock_timeout;
