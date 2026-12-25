-- Who may do what in which business (V2 step 1). Additive: the code before this migration keeps working on it.
--
-- users        = a login. One person, one row.
-- memberships  = that person in one business (tenant), with a role and personal exceptions.
-- What a role may do lives in code (src/lib/access/permissions.ts); `allow` and `deny` hold the exceptions.

-- The guards lock each table for a moment. If someone holds one for longer, give up and change nothing: run it again.
SELECT set_config('lock_timeout', '5s', true);

CREATE TABLE "memberships" (
  "id"         SERIAL PRIMARY KEY,
  "tenant_id"  INTEGER NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "user_id"    INTEGER NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "role"       TEXT NOT NULL DEFAULT 'member',
  "allow"      TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "deny"       TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  -- A person who leaves is disabled, never deleted: their name stays on what they did.
  "status"     TEXT NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "memberships_role_check" CHECK ("role" IN ('admin', 'manager', 'member')),
  CONSTRAINT "memberships_status_check" CHECK ("status" IN ('active', 'disabled'))
);
CREATE UNIQUE INDEX "memberships_tenant_id_user_id_key" ON "memberships"("tenant_id", "user_id");
CREATE INDEX "memberships_user_id_idx" ON "memberships"("user_id");
ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY; -- no policy: only the owner role (the app server) reads it

-- users.tenant_id and users.role stay until every reader is gone. Until then a users row written the old way (by hand,
-- by the seed) gets its membership here. An unknown role becomes the weakest one.
CREATE FUNCTION "users_home_membership"() RETURNS trigger AS $$
DECLARE r TEXT := CASE WHEN lower(btrim(NEW."role")) IN ('admin', 'manager') THEN lower(btrim(NEW."role")) ELSE 'member' END;
BEGIN
  INSERT INTO "memberships" ("tenant_id", "user_id", "role") VALUES (NEW."tenant_id", NEW."id", r)
  ON CONFLICT ("tenant_id", "user_id") DO UPDATE SET "role" = EXCLUDED."role", "updated_at" = CURRENT_TIMESTAMP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;
CREATE TRIGGER "users_home_membership_insert" AFTER INSERT ON "users" FOR EACH ROW EXECUTE FUNCTION "users_home_membership"();
CREATE TRIGGER "users_home_membership_role" AFTER UPDATE OF "role" ON "users" FOR EACH ROW
  WHEN (OLD."role" IS DISTINCT FROM NEW."role") EXECUTE FUNCTION "users_home_membership"();

INSERT INTO "memberships" ("tenant_id", "user_id", "role")
SELECT "tenant_id", "id", CASE WHEN lower(btrim("role")) IN ('admin', 'manager') THEN lower(btrim("role")) ELSE 'member' END FROM "users";

-- ── One business never points at another's records ──────────────────────────────────────────────
-- A foreign key proves the other row exists, not that it belongs to the same business. These triggers do.

-- Arguments: the column, the table it points at.
CREATE FUNCTION "tenant_ref_check"() RETURNS trigger AS $$
DECLARE
  ref INTEGER;
  ok BOOLEAN;
BEGIN
  EXECUTE format('SELECT ($1).%I', TG_ARGV[0]) INTO ref USING NEW;
  IF TG_ARGV[1] = 'users' THEN -- a login is shared; its membership says which businesses it works in (disabled counts: old work keeps its name)
    SELECT EXISTS (SELECT 1 FROM "memberships" m WHERE m."user_id" = ref AND m."tenant_id" = NEW."tenant_id") INTO ok;
  ELSIF TG_ARGV[1] = 'pipeline_stages' THEN -- a stage belongs to a business through its pipeline
    SELECT EXISTS (SELECT 1 FROM "pipeline_stages" s JOIN "pipelines" p ON p."id" = s."pipeline_id" WHERE s."id" = ref AND p."tenant_id" = NEW."tenant_id") INTO ok;
  ELSE
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE "id" = $1 AND "tenant_id" = $2)', TG_ARGV[1]) INTO ok USING ref, NEW."tenant_id";
  END IF;
  IF NOT ok THEN
    RAISE EXCEPTION '%.% = % belongs to another tenant than this row (%)', TG_TABLE_NAME, TG_ARGV[0], ref, NEW."tenant_id" USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;

CREATE FUNCTION "tenant_is_fixed"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '%: a record cannot move to another tenant', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;

-- Ours: its tenant_id points at tenants. The log has no foreign keys on purpose. Other products may share the schema.
CREATE FUNCTION "is_crm_table"("tab" OID) RETURNS boolean AS $$
  SELECT tab = '"lead_events"'::regclass OR EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
    WHERE k.conrelid = tab AND k.contype = 'f' AND k.confrelid = '"tenants"'::regclass AND a.attname = 'tenant_id');
$$ LANGUAGE sql STABLE SET search_path FROM CURRENT;

-- Puts both guards on every table that has a tenant_id. Safe to run again: a migration that adds a table or a foreign
-- key ends with SELECT "attach_tenant_guards"(); (a database test fails if one is missing).
CREATE FUNCTION "attach_tenant_guards"() RETURNS void AS $$
DECLARE
  r RECORD;
  wrong BIGINT;
  same TEXT;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname AS tab FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND "is_crm_table"(c.oid) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'tenant_fixed')
  LOOP
    EXECUTE format('CREATE TRIGGER "tenant_fixed" BEFORE UPDATE OF "tenant_id" ON %I FOR EACH ROW WHEN (OLD."tenant_id" IS DISTINCT FROM NEW."tenant_id") EXECUTE FUNCTION "tenant_is_fixed"()', r.tab);
  END LOOP;

  FOR r IN
    SELECT ch.oid, ch.relname AS tab, a.attname AS col, pa.relname AS parent
    FROM pg_constraint k
    JOIN pg_class ch ON ch.oid = k.conrelid
    JOIN pg_class pa ON pa.oid = k.confrelid
    JOIN pg_attribute a ON a.attrelid = ch.oid AND a.attnum = k.conkey[1]
    WHERE k.contype = 'f' AND ch.relnamespace = 'public'::regnamespace AND pa.relname NOT IN ('tenants') AND ch.relname <> 'memberships'
      AND "is_crm_table"(ch.oid)
      AND (pa.relname = 'pipeline_stages' OR EXISTS (SELECT 1 FROM pg_attribute t WHERE t.attrelid = pa.oid AND t.attname = 'tenant_id' AND NOT t.attisdropped))
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ch.oid AND t.tgname = 'tenant_ref_' || a.attname)
  LOOP
    -- Rows from before the guard must already be right: stop here rather than protect a wrong link.
    same := CASE r.parent
      WHEN 'users' THEN 'EXISTS (SELECT 1 FROM "memberships" p WHERE p."user_id" = c.%1$I AND p."tenant_id" = c."tenant_id")'
      WHEN 'pipeline_stages' THEN 'EXISTS (SELECT 1 FROM "pipeline_stages" s JOIN "pipelines" p ON p."id" = s."pipeline_id" WHERE s."id" = c.%1$I AND p."tenant_id" = c."tenant_id")'
      ELSE 'EXISTS (SELECT 1 FROM %3$I p WHERE p."id" = c.%1$I AND p."tenant_id" = c."tenant_id")' END;
    EXECUTE format('SELECT count(*) FROM %2$I c WHERE c.%1$I IS NOT NULL AND NOT ' || same, r.col, r.tab, r.parent) INTO wrong;
    IF wrong > 0 THEN
      RAISE EXCEPTION '%.%: % rows point at another tenant', r.tab, r.col, wrong;
    END IF;
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OF %I ON %I FOR EACH ROW WHEN (NEW.%I IS NOT NULL) EXECUTE FUNCTION "tenant_ref_check"(%L, %L)',
      'tenant_ref_' || r.col, r.col, r.tab, r.col, r.col, r.parent);
  END LOOP;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;

REVOKE EXECUTE ON FUNCTION "attach_tenant_guards"(), "is_crm_table"(OID) FROM PUBLIC;
DO $$ -- Supabase gives its API roles every new function by default
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION "attach_tenant_guards"(), "is_crm_table"(OID) FROM %I', r);
  END LOOP;
END $$;

SELECT "attach_tenant_guards"();
