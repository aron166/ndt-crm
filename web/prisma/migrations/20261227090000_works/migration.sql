-- V2 step 3: a job has its own record. Additive: the code before this keeps working.
--
-- works = one job for one customer, made when a person confirms that the customer accepted an offer. One offer makes one job,
-- so accepting twice finds the first one. How far it is comes from the dates in it, never from a stage somebody has to move:
--   cancelled_at > done_at > started_at > an open visit > nothing yet; the money is told apart (invoiced_at, payment_due, paid_at).
-- next_due is the day somebody has to do something about it; an open job always has one.
-- work_events = what happened to it, in order. Rows are only added.
-- An offer may be for a private person: quotes.company_id can be empty when there is a person.
--
-- Rollback: the old code first. Then, for the leads that carry_over_works() moved (history event 'job_split'):
--   UPDATE "leads" l SET "status" = 'ordered', "outcome" = 'open', "closed_at" = NULL, "next_action" = 'Megrendelt munka', "next_due" = now()
--     FROM "lead_status_history" h WHERE h."lead_id" = l."id" AND h."event" = 'job_split' AND l."status" = h."to_status";
--   DELETE FROM "lead_status_history" WHERE "event" = 'job_split';
--   UPDATE "tasks" SET "work_id" = NULL; UPDATE "lead_documents" SET "work_id" = NULL;
--   DROP FUNCTION "carry_over_works"(); ALTER TABLE "tasks" DROP COLUMN "work_id"; ALTER TABLE "lead_documents" DROP COLUMN "work_id";
--   DROP TABLE "work_events", "works";
-- quotes.company_id can be NOT NULL again only when no offer was made for a private person.

SELECT set_config('lock_timeout', '5s', true); -- rather fail and be run again than queue every write behind it

CREATE TABLE "works" (
  "id"             SERIAL PRIMARY KEY,
  "tenant_id"      INTEGER NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "lead_id"        INTEGER NOT NULL REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quote_id"       INTEGER REFERENCES "quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "company_id"     INTEGER REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "person_id"      INTEGER REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "assigned_to_id" INTEGER REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "title"          TEXT NOT NULL,
  "kind"           TEXT NOT NULL,
  "net_amount"     DECIMAL(65,30),
  "accepted_at"    TIMESTAMP(3) NOT NULL,
  "accepted_via"   TEXT NOT NULL,
  "accepted_note"  TEXT,
  "accepted_by_id" INTEGER REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "next_due"       TIMESTAMP(3),
  "started_at"     TIMESTAMP(3),
  "done_at"        TIMESTAMP(3),
  "cancelled_at"   TIMESTAMP(3),
  "cancel_reason"  TEXT,
  "invoiced_at"    TIMESTAMP(3),
  "invoice_number" TEXT,
  "payment_due"    TIMESTAMP(3),
  "paid_at"        TIMESTAMP(3),
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "works_kind_check" CHECK ("kind" IN ('demo', 'service', 'rental', 'purchase')),
  -- 'before' = from before jobs had their own record: nobody was asked how the yes came.
  CONSTRAINT "works_accepted_via_check" CHECK ("accepted_via" IN ('call', 'email', 'signed', 'in_person', 'before')),
  CONSTRAINT "works_offer_check" CHECK ("quote_id" IS NOT NULL OR "accepted_via" = 'before'),
  CONSTRAINT "works_done_or_cancelled_check" CHECK ("done_at" IS NULL OR "cancelled_at" IS NULL),
  CONSTRAINT "works_cancel_reason_check" CHECK (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)),
  CONSTRAINT "works_cancelled_unpaid_check" CHECK ("cancelled_at" IS NULL OR ("invoiced_at" IS NULL AND "paid_at" IS NULL)),
  CONSTRAINT "works_open_has_a_date_check" CHECK (
    ("next_due" IS NULL) = ("cancelled_at" IS NOT NULL OR ("done_at" IS NOT NULL AND ("paid_at" IS NOT NULL OR COALESCE("net_amount", -1) = 0)))
  )
);
CREATE UNIQUE INDEX "works_quote_id_key" ON "works"("quote_id");
CREATE INDEX "works_tenant_id_next_due_idx" ON "works"("tenant_id", "next_due");
CREATE INDEX "works_tenant_id_lead_id_idx" ON "works"("tenant_id", "lead_id");
CREATE INDEX "works_tenant_id_company_id_idx" ON "works"("tenant_id", "company_id");
CREATE INDEX "works_tenant_id_person_id_idx" ON "works"("tenant_id", "person_id");
ALTER TABLE "works" ENABLE ROW LEVEL SECURITY; -- no policy: only the owner role (the app server) reads it

CREATE TABLE "work_events" (
  "id"            SERIAL PRIMARY KEY,
  "tenant_id"     INTEGER NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "work_id"       INTEGER NOT NULL REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "event"         TEXT NOT NULL,
  "note"          TEXT,
  "before"        JSONB, -- the day and the price before this step, so that taking it back brings them back
  "actor_user_id" INTEGER REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "at"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "work_events_tenant_id_work_id_at_idx" ON "work_events"("tenant_id", "work_id", "at");
ALTER TABLE "work_events" ENABLE ROW LEVEL SECURITY;

-- The visit and the papers of a job.
ALTER TABLE "tasks" ADD COLUMN "work_id" INTEGER REFERENCES "works"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "tasks_tenant_id_work_id_idx" ON "tasks"("tenant_id", "work_id");
ALTER TABLE "lead_documents" ADD COLUMN "work_id" INTEGER REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "lead_documents_tenant_id_work_id_idx" ON "lead_documents"("tenant_id", "work_id");

ALTER TABLE "quotes" ALTER COLUMN "company_id" DROP NOT NULL;
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_for_someone_check" CHECK ("company_id" IS NOT NULL OR "person_id" IS NOT NULL);

-- The jobs that were kept on the lead until now ("ordered" and "won") get their own record.
-- NOT run here: it closes the sales the old code still signs off and invoices. Run it once, right AFTER the new code is live:
--   SELECT "carry_over_works"();
-- Safe to run again: it only takes leads that have no job. What it does not decide itself it names in a notice:
-- a stage and an outcome that say two things, a sale won by hand or with a demo only, and a second accepted offer.
CREATE FUNCTION "carry_over_works"() RETURNS INTEGER AS $$
DECLARE
  l RECORD;
  q RECORD;
  start_at TIMESTAMP(3);
  done TIMESTAMP(3);
  invoiced TIMESTAMP(3);
  paid TIMESTAMP(3);
  price NUMERIC;
  due TIMESTAMP(3);
  visit_at TIMESTAMP(3);
  is_demo BOOLEAN;
  w INTEGER;
  n INTEGER := 0;
BEGIN
  FOR l IN SELECT x."id", x."status", x."outcome" FROM "leads" x
    WHERE (x."status" IN ('ordered', 'won') OR x."outcome" = 'won') AND NOT EXISTS (SELECT 1 FROM "works" e WHERE e."lead_id" = x."id")
      AND (COALESCE(x."status", ''), COALESCE(x."outcome", '')) NOT IN (('ordered', 'open'), ('won', 'won')) ORDER BY x."id"
  LOOP
    RAISE NOTICE 'opportunity % left alone: stage %, outcome %. A person decides.', l."id", l."status", l."outcome";
  END LOOP;
  FOR l IN
    SELECT x.*, c."name" AS company_name, (SELECT p."person_id" FROM "opportunity_people" p WHERE p."lead_id" = x."id" AND p."is_main") AS main_person
    FROM "leads" x LEFT JOIN "companies" c ON c."id" = x."company_id"
    WHERE (x."status", x."outcome") IN (('ordered', 'open'), ('won', 'won')) AND NOT EXISTS (SELECT 1 FROM "works" e WHERE e."lead_id" = x."id")
    ORDER BY x."id" FOR UPDATE OF x
  LOOP
    -- Papers from before a loss, or before an order that was left, belong to an earlier round.
    SELECT max(h."at") INTO start_at FROM "lead_status_history" h
      WHERE h."lead_id" = l."id" AND (h."to_status" = 'lost' OR (h."from_status" = 'ordered' AND h."to_status" NOT IN ('ordered', 'won')));
    SELECT o."id", o."title", o."template", o."net_amount", o."accepted_at" INTO q FROM "quotes" o
      WHERE o."lead_id" = l."id" AND o."tenant_id" = l."tenant_id" AND o."status" = 'accepted' AND o."template" IS NOT NULL AND (start_at IS NULL OR o."created_at" > start_at)
        AND NOT EXISTS (SELECT 1 FROM "works" e WHERE e."quote_id" = o."id")
      ORDER BY (SELECT min(d."id") FROM "lead_documents" d WHERE d."quote_id" = o."id" AND d."kind" = 'order') NULLS LAST, o."accepted_at" DESC NULLS LAST, o."id" DESC LIMIT 1;
    SELECT max(h."at") INTO done FROM "lead_status_history" h WHERE h."lead_id" = l."id" AND h."event" = 'work_completed' AND (start_at IS NULL OR h."at" > start_at);
    SELECT max(h."at") INTO invoiced FROM "lead_status_history" h WHERE h."lead_id" = l."id" AND h."event" = 'invoice_sent' AND (start_at IS NULL OR h."at" > start_at);
    -- Ticking the invoice off on the tasks page counted as sent too.
    invoiced := COALESCE(invoiced, (SELECT max(COALESCE(t."completed_at", t."updated_at")) FROM "tasks" t WHERE t."lead_id" = l."id" AND t."status" = 'done'
      AND t."title" LIKE 'Számla kiállítása%' AND (start_at IS NULL OR t."created_at" > start_at)));
    -- "Won" after an order meant done and paid. "Won" by hand on an open sale said only that they want it: that job is still open.
    paid := NULL;
    IF l."status" = 'won' AND EXISTS (SELECT 1 FROM "lead_status_history" h WHERE h."lead_id" = l."id" AND h."from_status" = 'ordered' AND h."to_status" = 'won' AND (start_at IS NULL OR h."at" > start_at)) THEN
      paid := COALESCE(l."closed_at", l."status_entered_at", l."updated_at");
      done := COALESCE(done, paid);
    ELSIF l."status" = 'won' THEN
      RAISE NOTICE 'opportunity % was won by hand: its job is open now. If it ended long ago, a person closes it.', l."id";
    END IF;
    -- A price changed at the signature is only in that paper, and it is the one to invoice.
    price := COALESCE((SELECT (d."data"->'scopeChange'->>'newNetHuf')::numeric FROM "lead_documents" d
      WHERE d."lead_id" = l."id" AND d."kind" = 'completion' AND (start_at IS NULL OR d."created_at" > start_at) ORDER BY d."id" DESC LIMIT 1), q."net_amount", l."estimated_value");
    is_demo := COALESCE(q."template" = 'demo', false);
    due := CASE WHEN done IS NOT NULL AND (paid IS NOT NULL OR price = 0) THEN NULL ELSE COALESCE(l."next_due", now()) END;

    INSERT INTO "works" ("tenant_id", "lead_id", "quote_id", "company_id", "person_id", "assigned_to_id", "title", "kind", "net_amount",
      "accepted_at", "accepted_via", "next_due", "done_at", "invoiced_at", "payment_due", "paid_at")
    VALUES (l."tenant_id", l."id", q."id", l."company_id", l."main_person", l."assigned_to_id",
      -- A form's own code ("service_concrete") is not a title.
      COALESCE((SELECT t FROM unnest(ARRAY[trim(l."subject"), trim(l."service_interest")]) WITH ORDINALITY u(t, i) WHERE t <> '' AND t !~ '^[a-z0-9]+(_[a-z0-9]+)+$' ORDER BY i LIMIT 1),
        q."title", l."company_name", 'Job'),
      CASE WHEN q."template" = 'demo' THEN 'demo' WHEN q."template" IN ('rental', 'purchase') THEN q."template"
           WHEN l."offer_type" IN ('rental', 'purchase') THEN l."offer_type" ELSE 'service' END,
      price,
      COALESCE(q."accepted_at", CASE WHEN l."status" = 'ordered' THEN l."status_entered_at" END, l."closed_at", l."updated_at"), 'before',
      due, done, invoiced, CASE WHEN invoiced IS NOT NULL THEN invoiced + interval '8 days' END, paid)
    RETURNING "id" INTO w;
    INSERT INTO "work_events" ("tenant_id", "work_id", "event") VALUES (l."tenant_id", w, 'carried_over');

    UPDATE "lead_documents" d SET "work_id" = w WHERE d."lead_id" = l."id" AND d."work_id" IS NULL AND (start_at IS NULL OR d."created_at" > start_at);
    UPDATE "tasks" t SET "work_id" = w WHERE t."lead_id" = l."id" AND t."type" = 'meeting' AND t."status" IN ('created', 'in_progress') AND (is_demo OR t."booking_kind" IN ('job', 'private'));
    SELECT min(t."starts_at") INTO visit_at FROM "tasks" t WHERE t."work_id" = w AND t."starts_at" > now();
    IF l."status" = 'ordered' THEN
      -- The planned steps of the order: the job asks for them itself now. A call somebody agreed stays.
      UPDATE "tasks" t SET "status" = 'cancelled' WHERE t."lead_id" = l."id" AND t."status" IN ('created', 'in_progress') AND 'w2_lifecycle' = ANY(t."set_membership");
      IF is_demo THEN -- a demo does not close the sale: it waits for the demo, or for their decision after it
        UPDATE "leads" SET "status" = CASE WHEN done IS NULL THEN 'demo_booked' ELSE 'demo_done' END, "status_entered_at" = now(),
          "demo_done_at" = COALESCE("demo_done_at", done), "demo_credit_until" = COALESCE("demo_credit_until", done + interval '14 days'),
          "next_action" = CASE WHEN done IS NOT NULL THEN 'Demó riport kiküldése + döntési hívás' WHEN visit_at IS NULL THEN 'Demóidőpont egyeztetése' ELSE 'Demó' END,
          "next_due" = COALESCE(CASE WHEN done IS NULL THEN visit_at END, l."next_due", now()) WHERE "id" = l."id";
      ELSE
        UPDATE "leads" SET "status" = 'won', "outcome" = 'won', "closed_at" = COALESCE(l."status_entered_at", now()), "status_entered_at" = now(), "next_action" = NULL, "next_due" = NULL WHERE "id" = l."id";
      END IF;
      INSERT INTO "lead_status_history" ("tenant_id", "lead_id", "from_status", "to_status", "event") SELECT l."tenant_id", l."id", 'ordered', x."status", 'job_split' FROM "leads" x WHERE x."id" = l."id";
    END IF;
    IF is_demo AND l."status" = 'won' THEN
      RAISE NOTICE 'opportunity % is closed as won with a demo only: a person opens a new one if more is to come.', l."id";
    END IF;
    IF EXISTS (SELECT 1 FROM "quotes" o WHERE o."lead_id" = l."id" AND o."status" = 'accepted' AND o."template" IS NOT NULL AND o."id" <> q."id" AND (start_at IS NULL OR o."created_at" > start_at)) THEN
      RAISE NOTICE 'opportunity % has more than one accepted offer: only offer % got a job. A person decides about the rest.', l."id", q."id";
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SET search_path FROM CURRENT;
REVOKE EXECUTE ON FUNCTION "carry_over_works"() FROM PUBLIC;
DO $$ -- Supabase gives its API roles every new function by default
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION "carry_over_works"() FROM %I', r);
  END LOOP;
END $$;

SELECT "attach_tenant_guards"();
