-- V2 step 2: a lead row is an opportunity, and it knows the people around it. Additive: the code before this keeps working.
--
-- opportunity_people = the people on the customer's side of one opportunity, each with what they are in it.
-- Exactly one of them can be the main contact: the one who decides, or the one who asked. That is who the opportunity belongs
-- to at the customer. Our own colleague stays leads.assigned_to_id.
--
-- Rollback: the old code first, then DROP TRIGGER "leads_main_contact_insert"/"leads_main_contact_update" ON "leads",
-- DROP FUNCTION "lead_main_contact"(), DROP TABLE "opportunity_people", ALTER TABLE "lead_status_history" DROP COLUMN "note".

SELECT set_config('lock_timeout', '5s', true); -- rather fail and be run again than queue every write behind it

CREATE TABLE "opportunity_people" (
  "id"         SERIAL PRIMARY KEY,
  "tenant_id"  INTEGER NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "lead_id"    INTEGER NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "person_id"  INTEGER NOT NULL REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "roles"      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "is_main"    BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "opportunity_people_roles_check" CHECK ("roles" <@ ARRAY['decides', 'asked', 'pays', 'on_site']),
  CONSTRAINT "opportunity_people_main_check" CHECK (NOT "is_main" OR "roles" && ARRAY['decides', 'asked'])
);
CREATE UNIQUE INDEX "opportunity_people_lead_id_person_id_key" ON "opportunity_people"("lead_id", "person_id");
CREATE UNIQUE INDEX "opportunity_people_one_main" ON "opportunity_people"("lead_id") WHERE "is_main";
CREATE INDEX "opportunity_people_tenant_id_person_id_idx" ON "opportunity_people"("tenant_id", "person_id");
ALTER TABLE "opportunity_people" ENABLE ROW LEVEL SECURITY; -- no policy: only the owner role (the app server) reads it

-- Every door that opens a lead writes leads.contact_id (a person at a company). That person is the main contact here, so the
-- two can never disagree. No contact_id says nothing: a private person has no company, and is written here directly.
CREATE FUNCTION "lead_main_contact"() RETURNS trigger AS $$
DECLARE p INTEGER;
BEGIN
  SELECT c."person_id" INTO p FROM "contacts" c WHERE c."id" = NEW."contact_id";
  IF p IS NULL THEN RETURN NULL; END IF;
  UPDATE "opportunity_people" SET "is_main" = false WHERE "lead_id" = NEW."id" AND "is_main" AND "person_id" <> p;
  INSERT INTO "opportunity_people" ("tenant_id", "lead_id", "person_id", "roles", "is_main") VALUES (NEW."tenant_id", NEW."id", p, ARRAY['asked'], true)
  ON CONFLICT ("lead_id", "person_id") DO UPDATE SET "is_main" = true,
    "roles" = CASE WHEN "opportunity_people"."roles" && ARRAY['decides', 'asked'] THEN "opportunity_people"."roles" ELSE "opportunity_people"."roles" || ARRAY['asked'] END;
  RETURN NULL;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE TRIGGER "leads_main_contact_insert" AFTER INSERT ON "leads" FOR EACH ROW
  WHEN (NEW."contact_id" IS NOT NULL) EXECUTE FUNCTION "lead_main_contact"();
CREATE TRIGGER "leads_main_contact_update" AFTER UPDATE OF "contact_id" ON "leads" FOR EACH ROW
  WHEN (NEW."contact_id" IS NOT NULL AND NEW."contact_id" IS DISTINCT FROM OLD."contact_id") EXECUTE FUNCTION "lead_main_contact"();

INSERT INTO "opportunity_people" ("tenant_id", "lead_id", "person_id", "roles", "is_main", "created_at")
SELECT l."tenant_id", l."id", c."person_id", ARRAY['asked'], true, l."created_at" FROM "leads" l JOIN "contacts" c ON c."id" = l."contact_id";

-- Why a stage changed, in a person's words. Used when a lost opportunity opens again. Goes with the lead when it is deleted.
ALTER TABLE "lead_status_history" ADD COLUMN "note" TEXT;

SELECT "attach_tenant_guards"();
