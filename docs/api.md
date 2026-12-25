# Helm CRM — HTTP API

Public, key-authenticated endpoints. Everything a human does on the lead board can
be done here, so a machine (n8n, a Claude Code routine, a voice agent) can drive
the same pipeline. Base URL: `https://ndt-crm.vercel.app`.

## Auth

Every request: `Authorization: Bearer helm_<key>`. Keys are minted per app in
**Settings → API kulcsok** (plaintext shown once; only the SHA-256 hash is stored)
and carry their own **tenant** and **sourceApp** — neither can be set from the body.
The Supabase service-role key is **not** accepted anywhere.

- `401` missing/invalid/revoked key · `429` over 30 req/min per key · `400` Zod
  validation failed (`details` = flattened field errors) · `404` entity not in the
  key's tenant.
- Wire format: JSON, **snake_case** keys, ISO-8601 datetimes (UTC).
- Writes are audited (`audit_log`, actor = the key's app slug) and, where a human
  would have left a trace, append an `interactions` row.

### Key scopes

`app_api_keys.scopes` is a space-separated list. `NULL` = legacy key: no restriction,
exactly as before. A scoped key outside its scopes gets `401` (key not valid for this route).
An empty or all-unknown list is a key that may do nothing.

| Scope | Opens |
|---|---|
| `leads:write` | `POST /api/leads`, `POST /api/events` |
| `prospects:write` | `POST` and `DELETE /api/campaigns/:slug/members`: apply (`dry_run: false`) and undo a prospect load. A write on a running campaign still sends it back to draft for re-approval. The batch id must start with `<app slug>-` (a key never undoes a person's load). A scoped key without this scope cannot dry-run these routes either. |
| `read` | every other `GET` / `HEAD` (including `GET /api/leads`, personal data) |

Every other route (content, outcomes, PATCH and so on) is for legacy keys only.

```bash
export CRM=https://ndt-crm.vercel.app
export KEY=helm_xxxxxxxx
```

## Leads

### `POST /api/leads` — create an inbound lead

```bash
curl -X POST $CRM/api/leads \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{
    "company_name": "Teszt Kft",
    "contact_name": "Kiss Anna",
    "contact_email": "anna@teszt.hu",
    "contact_phone": "+36 30 123 4567",
    "message": "Érdekel a betonszkennelés",
    "service_interest": "GPR",
    "channel": "cold_email",
    "campaign": "gp8800-launch-1",
    "utm_source": "gmail",
    "qualification": {
      "intent_path": "task",
      "situation": "company",
      "concrete": "wall",
      "goal": "drill",
      "size": "kb. 40 m2",
      "postcode": "9024",
      "timing": "this_week",
      "own_device": "maybe"
    },
    "send_intro": true
  }'
# → 201 { "ok": true, "leadId": 12, "tier": "A", "intro": "email", "companyId": 3, "personId": 7 }
```

| field | notes |
|---|---|
| `company_name` | required |
| `contact_email` **or** `contact_phone` | at least one |
| `contact_name`, `message`, `service_interest`, `source` | optional |
| `channel` | `cold_email · landing · linkedin · meta_ads · referral · import · manual` (default `landing`) |
| `campaign` | free text tag |
| `utm_*`, `referrer`, `landing_variant`, `lead_score`, `priority` | stored on `custom_fields` |
| `gclid`, `fbclid`, `entry_path`, `submit_path`, `landing_route`, `last_touch_utm_{source,medium,campaign,content,term}`, `last_touch_referrer` | stored on `custom_fields`; `utm_*` stay the first touch; each bounded (200 to 500 chars) |
| `idempotency_key` / header `Idempotency-Key` | optional, one value per submission (header and field must agree). A repeat from the same app returns `200 { deduped: true, leadId }` with the first lead: no second lead, intro e-mail, alert or automation. The lead is stamped `custom_fields.effects_done_at` when its post-commit effects (intro, alert, ping, automations) ran; a repeat older than 60 s on an unstamped lead runs them once and stamps it (`effectsRecovered: true`). Stored app-namespaced in `leads.thread_key` |
| `qualification` | optional `{ slug: answer }` — the locked qualification model, see below |
| `question_set` | **optional** — which named question set the form asked (`rovid` \| `felmeres` \| whatever the tenant named). Recorded with the answers; never validated against our set list, never required |
| `send_intro` | optional bool — send the termékismertető now (see below) |

Company is deduped by name (case-insensitive), person by email. The lead lands in
the tenant's initial column (`new`) and fires `lead_created` automations (whose
condition fields now include `tier`).

The answer comes as soon as the lead and its first call are saved. Alerts, automations and
a slow intro mail run after it, so a slow mail service never looks like a failed intake.

Response: `leadId`, `companyId` (`null` for a private person: no company is made up), `personId`, plus `tier` (`A|B|C|D|E|null`) and,
when `send_intro` was true and the result was known within 2 seconds, `intro` (`email` — sent and logged · `task` — a
"Küldd el a termékismertetőt" task was created instead · `skipped` — it failed and
was reported; the lead itself is still created).

#### `qualification` — the locked model (2026-09-07)

**The slugs are permanent.** One intake for every channel; the `gate` question
branches. Send only the answers you have — a partial object is fine, it just may
not place the lead in a tier.

| branch | slugs |
|---|---|
| gate (everyone) | `gate` — `task` \| `curious`. **`intent_path` is accepted as an alias** and is stored as `gate`. |
| A — `task` | `situation` (`company` \| `pro` \| `private`) · `concrete` (`wall` \| `slab` \| `bridge` \| `other`) · `goal` (`drill` \| `condition` \| `technology`) · `size` · `postcode` · `timing` (`this_week` \| `this_month` \| `no_date`) · `own_device` (`yes` \| `maybe` \| `no`) |
| B — `curious` | `hook` · `use_case` · `work` (+ email). No postcode, no date → nurture pool. |

Values are free text (≤2000 chars each): the tokens above are what the landing
form posts, but the CRM also reads a setter's Hungarian ("cég", "födém", "talán",
"ezen a héten"). Unknown slugs are **stored, not rejected**, on intake — losing a
real answer to a renamed question is worse than an orphan key. (`PATCH` is
stricter: see below.)

#### `tier` — derived by default, pre-settable at intake only

`leads.tier` is recomputed from the answers on **every** write (intake, setter
panel, `PATCH`). It is a column, so the board filters and counts on it.

`POST /api/leads` also accepts an optional `tier` in the payload, for a caller
that already knows it — cold-outreach leads arrive pre-tiered by research and
carry no qualification answers yet. That pre-tier is used **only** when the
payload carries no qualification answers, or when the answers are not yet
placeable (`computeTier` → `null`). The moment the answers do place the lead,
the derived tier wins and the submitted `tier` is ignored — so a setter filling
in answers later still takes over, while a half-answered reply never erases what
the research already knew.

| tier | rule | response Péter expects |
|---|---|---|
| **A** machine prospect | `situation=company` **and** (`own_device` ∈ {`yes`,`maybe`} **or** `goal=technology`) | call within 1 h |
| **B** company job | `situation=company`, concrete structure, `timing` set | call same day |
| **C** professional | `situation=pro` | call within 2 days |
| **D** private | `situation=private` | auto-email, booked only when we're in the area |
| **E** nurture | `gate=curious` | intro PDF, no human effort |
| `null` | not placeable yet (no `situation`, or a company with neither a machine signal nor a datable concrete job) | — |

A **missing** answer never promotes: the spec's literal "own_device ≠ no" would
make every partial payload a tier A, so A requires an explicit positive signal.

Free-typed answers (what a setter puts in the panel, as opposed to the landing
form's tokens) are matched on **word boundaries**, not substrings, and a keyword
sitting inside a negation is ignored — "nem a technológia érdekel" is not
`goal=technology`. `hanem` / `de` end the negation, so "nem tégla, hanem beton"
still reads as concrete.

When an answer carries **two** competing tokens, **keyword-table order decides**,
and each slot is ordered for the mistake that costs most:

- `concrete`, `gate` and `situation` put the **kill answer first** — "Falban, de
  nem beton" is not a concrete job, and "Érdeklődnék, de konkrét feladatunk van"
  is a task, not a browse.
- `own_device` is the one slot ordered **positive-first**, because the answer to
  "van saját műszered?" almost always opens with *nem*: "Nincs, de vásárolnánk
  egyet" and "Igen, de még nem döntöttünk" are both machine prospects. A bare
  "nem" with no positive anywhere still reads as `no`.

Tier A needs a **positive** machine signal — `own_device` yes/maybe (purchase
intent counts: "vásárolnánk", "beszerezzük", "gondolkodunk rajta"), or a
statement about the technology. An answer that **asks** something — an
interrogative opener plus a question mark, "Milyen műszerrel csinálják?",
"Milyen technológiával dolgoznak?" — states nothing about the lead and tiers
nothing.

A `timing` answer counts as "set" when it names a timeframe. **A named date
always wins:** "Október 5-én, majd egyeztetünk" and "Nem biztos, de október 5-én
kezdünk" are both set. Only when nothing in the answer points at a point in time
do the undecided phrasings ("még nem dőlt el", "nem tudjuk", "valamikor ősszel")
turn it off, so a shrug cannot promote a company lead to B.

> ⚠️ An answer with neither a date nor a shrug still counts as set — that is the
> long-standing permissive default, so junk like "igen" or "ok" in the `timing`
> slot reads as a date. Tightening it is a product decision (it would start
> dropping leads out of B), not a bug fix.

> ⚠️ **`tier` only reaches an automation at intake.** `POST /api/leads` puts the
> derived tier into the `lead_created` event, so a "tier A → call within 1 h"
> rule fires for leads the landing form already tiered A. A setter who promotes a
> lead to A **on the phone** updates the column and the badge but fires **no**
> automation — `setLeadQualification` emits no event. Adding a
> `lead_tier_changed` trigger is a product decision, not a bug fix; it is Áron's
> call. (Vanda, #81.)

#### `thread_key` + `draft_key` — cold-email reply intake

A reply to a cold email we sent. It takes **two** keys, because they answer two
different questions:

| field | what it identifies | grain |
|---|---|---|
| `thread_key` | the **email conversation** (the Gmail thread id) | one real conversation |
| `draft_key` | the **outreach** we sent — `email_drafts.thread_key` | campaign + company (shared by all 4 touches) |

```bash
curl -X POST $CRM/api/leads -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "company_name": "Vasmű Zrt.", "contact_email": "kovacs@vasmu.hu",
        "channel": "cold_email", "campaign": "BirdsView Q4",
        "thread_key": "gmail-thread-aaa111", "draft_key": "birdsview-q4:42" }'
# new reply   → 201 { "ok": true, "leadId": 31, "tier": null, "companyId": 42, "personId": 88, "draftId": 5 }
# seen before → 200 { "ok": true, "leadId": 31, "deduped": true, "companyId": 42 }
```

**Why two keys.** `draft_key` is `threadKeyFor(campaign, companyId)` and is
identical for touches 1-4, so using it for idempotency would mean *one lead per
campaign per company*: a prospect who answers "not now" to touch 1 and "send the
quote" three weeks later would have the second reply silently swallowed as a
duplicate. `thread_key` is per conversation, which is what idempotency actually
needs.

1. **Idempotent on `thread_key`.** If a lead already carries it, **nothing is
   written** and you get `200 { deduped: true }` with the original lead — no
   second lead, no second company, no intro email, no `lead_created` automation.
   A unique index on `(tenant_id, thread_key)` is the guarantee, so two
   concurrent posts cannot both win; the loser also returns the 200. Both keys
   are lowercased on the way in, so a case variant is the same key.
2. **A thread key must be vouched for.** With `channel: cold_email` and a
   `draft_key` that resolves to a real draft of yours, the key is stored as sent.
   Without a draft (2026-11-10, the growth cold-email tool, which has no CRM
   drafts), the key is stored **namespaced by your app key** under a reserved
   prefix: `app~<app slug>~<key>`. A `thread_key` you send may not start with
   `app~` (that is a `400`), so nobody can forge another app's key. Dedupe matches
   exactly one form: the raw key when a draft vouches, otherwise your namespaced key. This endpoint is
   CORS-open and draft keys are enumerable, so an unvouched raw key would let
   anyone with a tenant app key claim a thread, burning it, so the genuine reply
   later returns `deduped: true` and is silently discarded. Other channels never store a thread key.
3. **The company comes from the draft**, not from dedupe-by-name on whatever the
   replier typed — sidestepping the weak spot of this intake (exact-name
   matching collapses every `"(magánérdeklődő)"` onto one row).
4. **A reply stops the sequence.** The answered draft goes `sent → replied`
   (only a *sent* draft can be replied to), and every still-queued touch for that
   company and campaign goes `draft`/`approved` → **`cancelled`**, so nobody can
   later send cold touch 3 to someone who already answered.

5. **Campaign dashboard fields (2026-09-17).** The answered draft also gets
   `replied_at` (now) and, when sent, `reply_type` — one of `interested`,
   `question`, `forwarded`, `not_now`, `no`, `unsubscribed`, `auto_reply`
   (optional; anything else is a `400`). The new lead inherits the draft's
   `campaign` when the payload has none.

`draftId` in the response names the draft this reply answered (newest sent touch
first). A payload with no `thread_key` behaves exactly as it always has.

#### `send_intro`

> ⚠️ **Not idempotent.** A retried or double-submitted `POST /api/leads` creates a
> second lead *and* a second intro email or task; the company/person dedupe does
> not cover it. The landing form must not retry blind. (Vanda, #81 — deferred,
> needs a dedupe-window decision.)

`true` → the intro email goes out immediately, and is logged as an outbound
interaction, when **all three** hold: the Resend integration is connected, a
`contact_email` was given, and `tenants.settings.introMaterialUrl` holds an
`https://` link (set at `/leads/setup`).

Otherwise a task **"Küldd el a termékismertetőt"** is created on the lead, due
tomorrow, with the audit `reason` naming which one was missing —
`no_intro_url`, `no_email` or `resend_unavailable`. In particular, with **no
link configured the mail is never sent**: a task is created instead, because
emailing a customer a placeholder where the link should be is worse than
telling a human to send it. Intake never fails because the email did.

### `GET /api/leads` — list (paginated, never unbounded)

```bash
curl "$CRM/api/leads?status=recall&outcome=open&assigned_to=2&page=1&page_size=25" \
  -H "Authorization: Bearer $KEY"
# → 200 { "ok": true, "items": [ …lead… ], "page": 1, "page_size": 25, "total": 3, "total_pages": 1 }
```

Filters: `status` (column key), `outcome` (`open|won|lost`), `assigned_to` (user id),
`campaign` (exact campaign / import batch tag, e.g. `launch-2026-11`), `q` (2 to 100 chars:
contains, case-insensitive, over company name, person first or last name, email and phone
on the contact or the person, and subject), `page` (1-based), `page_size` (≤100, default 25). Sorted newest first.

### `GET /api/leads/queue?limit=&assigned_to=` (2026-11-11)

The hívólista in the CRM's own order (the `/leads` call-list view): open, unconverted leads
outside the side stages and without replies that still wait for a check, `next_due` ascending (no due date last), then oldest first.
`limit` 1 to 200 (default 50). Each item: `id, name, personName, role, town, phone, tier,
attempts, nextAction, nextDue, status, group` where `group` is
`overdue | today | tomorrow | later | none` (Budapest calendar days).

### `GET /api/leads/:id/slots?days=&count=&kind=&wanted=` (2026-11-11)

Read only, books nothing. The same ranked, feasible slots the booking drawer shows
(`POST /api/booking/slots`, session auth), for the lead's site: its stated postcode, else
the company address (then every slot carries the `site_assumed` flag and `siteSource` is
`company_address_assumed`). `days` 1 to 60 (default 21), `count` 1 to 20 (default 3), `kind`
a booking kind, `wanted` the customer's preferred day. Times are Budapest wall-clock by
construction (`lib/booking/time.ts`), independent of the server timezone. 404 for a lead of
another tenant. To book, a human uses the lead page drawer.

### `GET /api/bookings?from=&to=&assigned_to=` (2026-11-11)

Open bookings (tasks with `starts_at`, not done or cancelled) starting in `[from, to)`,
oldest first, at most 500 (`truncated: true` when the cap was hit). `from` and `to` are ISO dates or instants, range at most 62 days.
Each item: `id, title, description, type, status, startsAt, estimatedMinutes, bookingKind,
siteAddress, siteSource, siteSettlement { id, name, county }, equipment { id, name },
assignedTo { id, name }, company { id, name, city, address }, lead { id, message, nextAction }`.

### `GET /api/leads/:id` — detail

Returns the lead with `qualification` (the setter answers), `company`,
`contact.person`, the last 50 `interactions`
(newest first: `type`, `direction`, `outcome`, `notes`, `occurred_at`, `user_id`) and
`openTasks` (e.g. the pending callback).

```bash
curl $CRM/api/leads/12 -H "Authorization: Bearer $KEY"
```

### `PATCH /api/leads/:id` — move / close / assign / tag

```bash
curl -X PATCH $CRM/api/leads/12 \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "status": "call_2", "assigned_to_id": 2, "custom_fields": { "gmail_thread_id": "18f3…", "old_key": null } }'
```

| field | effect |
|---|---|
| `status` | move to a column (must exist for the tenant) — fires `lead_status_changed`. `offer_sent` is a `400` until an offer of the lead is marked sent ("Elküldtem" or "Küldés e-mailben" on the lead page). `ordered` and `won` are a `400`: only a person accepts an offer, in the CRM, and that makes the job. A demo with a job of its own is held or called off there, so `demo_done` and `recall` are a `400` from `demo_booked` while that job is open |
| `status: "recall"` | a pause: the opportunity keeps the stage it stood at. When `recall_date` comes (or a person resumes it) its `status` goes back to that stage (`qualified`, `offer_sent`, `demo_done`, else `contacting`) with one call to make, event `recall_date_reached` or `resumed`. In the CRM a person can pause from every open stage (event `paused`) |
| `outcome` | `won` is a `400` (only an accepted offer closes it as won) · `lost` — **`lost_reason` required** (3–500 chars free text); on an open lead an app only **proposes** it: the lead stays open, the answer carries `"proposed": "lost"` and a person decides in the CRM (2026-12-22; `status: "lost"` works the same) · `open` re-opens a lost lead |
| `lost_reason` | only valid together with `outcome: "lost"`, and mandatory with it |
| `assigned_to_id` | user id or `null` |
| `custom_fields` | shallow-merged; a `null` value deletes the key (≤16 KB) |
| `qualification` | setter answers, **merged**: `{ "<question slug>": "<free text>" }`. Every submitted slug is authoritative, so `""` clears that answer. A slug the tenant does not currently ask about is a `400` — see below |

Order applied: assign → custom_fields → qualification → status → outcome. First failure returns
`400 { error }` (earlier steps stay applied). Response: `{ ok, lead }`.

### `POST /api/leads/:id/interactions` — log a call outcome

Same payload and **same rules as the "Hívás eredménye" modal** (one shared server
function): a note is always required; `callback_requested` needs `callback_at`
(date **and** hour); `meeting_booked` needs `demo_with`; `not_interested` and
`disqualified` need a **`lost_reason`** (3–500 chars) — the outcome key alone is
not a reason (Péter, 2026-09-07).

```bash
curl -X POST $CRM/api/leads/12/interactions \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "outcome": "callback_requested", "note": "Kedden 10-kor hívjuk vissza", "callback_at": "2026-09-08T08:00:00Z", "assigned_to_id": 2 }'
# → 201 { "ok": true, "interactionId": 91, "status": "recall", "outcome": "open", "taskId": 40 }
```

`call_id` (optional, ≤200 chars, unique per tenant) makes the POST idempotent: a repeat with the
same `call_id` writes nothing and returns `200 { "ok": true, "deduped": true, "interactionId": <first> }`,
the same answer `/api/calls/result` gives. A `call_id` already used on a different lead is a `409`
(nothing written): a `call_id` is unique per tenant, not per lead.

**Which route logs a confirmed voice call** (the cockpit, after Péter presses "Igen"): this one,
with `call_id` = the confirmation's id. It is the human-confirmed path, the same function as the
modal, so `meeting_booked` applies directly. `not_interested` and `disqualified` are saved, but do not close the
lead (2026-12-22: only a signed-in person closes one): the answer carries `"outcome": "open", "proposed": "lost"`,
nobody is told to call the lead meanwhile, and the CRM asks a person. `POST /api/calls/result` is for an
UNconfirmed machine parse: by design it holds those two outcomes back as a confirm task, which after
a confirmation would only ask Péter twice. Put "megerősítve Telegramon" in `note`: the API records
the app key as the actor, not Péter.

#### Booking a demo (2026-09-17) — optional for API callers, NOT a breaking change

`outcome: "meeting_booked"` can now also schedule the demo. **For app-key
callers the two fields are optional**: a payload without them behaves exactly
as before (lead moves to `demo_aron`/`demo_peter`, no booking task). The CRM's
own UI (call modal, `/drive`) always sends them — only human users are required
to give a date.

| field | notes |
|---|---|
| `booking_at` | ISO datetime — when the visit starts. Must not be in the past. |
| `booking_kind` | `multi_unit_demo` \| `single_machine_demo` \| `job` \| `private` — the rung of the booking priority ladder (multi-unit demo > single machine > 1M+ job > 300k+ job > private). The money rungs are derived from the deal value or the lead estimate; the demo rungs cannot be, hence this field |

Rules: the two fields come **as a pair** (one without the other is a `400`),
and only with `outcome: "meeting_booked"`. The booking task is assigned to the
demo host named by `demo_with` (tenant config `settings.demoHosts`), not to the
caller.

```bash
curl -X POST $CRM/api/leads/12/interactions \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "outcome": "meeting_booked", "note": "Kedden 10-kor demó", "demo_with": "peter",
        "booking_at": "2026-09-22T08:00:00Z", "booking_kind": "single_machine_demo" }'
# → 201 { "ok": true, "interactionId": 92, "status": "demo_peter", "taskId": null,
#         "bookingTaskId": 41, "bookingConflicts": [] }
```

The response always carries `bookingTaskId` (null when nothing was booked) and
`bookingConflicts`: other bookings of the same host that collide with this one
(overlap, or less than 30 min travel gap). They are **flagged, never
auto-cancelled** — each entry is `{ taskId, title, startsAt, overlapMinutes,
movable }`, where `movable` is `"new"` or `"existing"`: the lower-priority side a
human may move. The booking is written either way.

`script_variant` (optional) records which call-script A/B variant was used. It
must be one of the tenant's keys (`tenants.settings.scriptVariants`, edited at
`/leads/setup`) — an unknown key is a `400`, never a silent write, because the
point of the variant is that its outcomes can be counted. It lands on the
interaction row, so re-wording or deleting a script never rewrites history.

| `outcome` | what happens |
|---|---|
| `no_answer` | stage advances `new → call_1 → call_2 → call_3 → call_3_plus` |
| `wrong_number` | logged only |
| `wants_offer` | the lead moves to `qualified` (from `new`, `contacting`, `discovery_booked` or `recall`); `offer_type` becomes `service` when it had none; later stages keep their stage |
| `offer_accepted` | an app only **reports** the yes: the call is saved, the lead keeps its stage, and a person gets the task to confirm it. Confirming accepts the offer and makes the job |
| `not_interested`, `disqualified` | **requires `lost_reason`**; logged in the CRM by a person: lead `outcome = lost`, leaves the board. Sent by an app: the call is saved, the lead stays open with `proposed: "lost"` and leaves the call lists until a person answers |
| `callback_requested` | creates a `call` task due at `callback_at` (assigned to `assigned_to_id`), moves to `recall` |
| `meeting_booked` | moves to `demo_aron` / `demo_peter` per `demo_with` (`aron|peter`); optional `booking_at` + `booking_kind` schedule the demo — see below |

Any earlier open callback task for the lead is marked done (the call happened).
A closed lead (`won`/`lost`) rejects with `400` — re-open it first via PATCH.

### Question sets and the setter question list

The **answers** live on the lead (`qualification`); the **question model** is tenant
config, edited at `/leads/setup`. They are split on purpose: re-wording a question
keeps the answers attached, and removing one does not destroy what was already
captured.

The model is two lists in `tenants.settings`:

| key | shape |
|---|---|
| `qualificationSets` | ordered `{ key, label }[]` — the named sets. Seeded `rovid` (the short form that runs in ads) and `felmeres` (the discovery questions) |
| `qualificationQuestions` | ordered questions. `{ slug, label, phoneLabel?, type?, options?, allowOther?, required?, branch?, audience?, sets? }` |

`label` is the **form** wording, `phoneLabel` the wording the setter reads on the
phone — the same question asked two ways, one slug, one statistics bucket.
`type` is `choice · text · number · postcode · contact` (default `text`);
`options` applies to `choice`, `allowOther` says an "egyéb" free text is accepted;
`branch` is `task · curious` and `audience` is `company · private`, both absent
meaning "asked of everyone". `sets` lists the set keys the question is asked in —
**a question may be in several**, which is exactly how the long form and the phone
call ask the same thing.

A question stored before sets existed (`{ slug, label }` only) is read as a
`felmeres` question. Nothing about the answer side changed.

### Answer provenance — form vs call

`leads.answer_sources` records, per slug, what the **form** said and what the
**setter** said, each with its own timestamp (and, for a form answer, the
`question_set` and `campaign` it arrived on).

`leads.qualification` is unchanged: it is still the flat `{ slug: answer }` map,
and it is still what `computeTier` and every statistic read. It now holds the
**effective** answer per slug — the setter's when there is one, the form's
otherwise. A setter answer therefore never overwrites a form answer; it outranks
it, and both stay visible on the lead with their source and time.

```bash
curl -X PATCH $CRM/api/leads/12 \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "qualification": { "area_m2": "kb. 400", "deadline": "" } }'
# → sets area_m2, clears deadline, leaves every other answer alone
```

`GET /api/leads/:id` returns the current slugs plus `tier`; on **PATCH** an unknown
slug is rejected rather than stored, because a typo'd key would sit in the JSON
forever with no question to render it (intake is deliberately more forgiving —
see above). Answers are ≤2000 chars each. Every write recomputes `tier`.

The default list is the locked model's `gate` + Branch A seven + Branch B three,
with the spec's draft Hungarian marked ⚠️ until Áron signs off on the wording.

### Machine sales: the `gepeladas` set, scan job vs machine sale (2026-11-11)

No new endpoint and no new column: a BirdsView machine sale uses the routes above.

- **Questions.** `scripts/seed-machine-sales.mjs` adds the set `gepeladas` and 12 questions
  (Mira's MACHINE-SALES-SYSTEM.md section 4) to `qualificationQuestions`. Their slugs:
  `pain_story`, `situations_per_year`, `parallel_sites`, `operator_role`, `use_mode`,
  `competing_lab`, `funding_route`, `budget_window`, `site_outside_budapest`, `capex_signer`,
  `capex_signer_at_demo`, `units_estimate`. Write them like any answer:
  `PATCH /api/leads/:id { "qualification": { "funding_route": "hitel", "units_estimate": "2" } }`,
  or at intake with `question_set: "gepeladas"`. Before the seed has run these slugs are unknown
  and PATCH rejects them. These are section 4's six questions split into 12 answers; two of its fields already existed: `concrete` (pain) and `timing`.
- **Scan job or machine sale.** `offer_type` (`service` = scan job, `purchase` / `rental` = machine),
  set with a stage move (`PATCH { "status": "qualified", "offer_type": "purchase" }`); before it is set,
  the intake `intent` decides (`purchase` / `rental`). A "credits into purchase" shape is the
  `funding_route` answer `mérési díjak beszámítása`, not an intent.
- **Won.** An accepted offer makes a job (`/work`), not a deal. Deals made from leads before that stay as they are,
  with `custom_fields.saleKind` = `machine` | `scan`, `fromLeadId` and `offerType`.
- **Deal stages and fields** of the "Gépeladás" pipeline: see `/api/deals` below.

## Deals

App key, same auth and rate limit as `/api/leads`. Tenant scoped.

### `GET /api/deals?pipeline_id=&stage_id=&page=&page_size=`
Paginated (max 100), newest first. Each item: `id, title, value, currency, pipelineId, stageId,
stage { name, isTerminalWon, isTerminalLost }, companyId, company { name }, personId, assignedToId,
customFields, convertedFromLeads [{ id }], expectedCloseDate, stageEnteredAt, createdAt, updatedAt`.

### `GET /api/deals/:id`
The deal plus `pipeline { name, stages [{ id, name, position, isTerminalWon, isTerminalLost }],
customFields [{ key, label, type, options }] }`: the stage ids a move may use and the field keys a
PATCH may write.

### `PATCH /api/deals/:id`
```json
{ "custom_fields": { "offer_sent_at": "2026-11-20", "demo_moments": "művezető kezelte a gépet,statikus megkapta az adatlapot" },
  "stage_id": 41 }
```
- `custom_fields` merges; only keys the deal's pipeline defines are accepted (so `saleKind`,
  `fromLeadId`, `offerType` cannot be overwritten); `null` deletes a key. Values are strings in the
  form the `/deals` modal stores: `number` digits, `date` `YYYY-MM-DD`, `single_select` one option,
  `multi_select` options joined with commas. A wrong key or value, or a bad `stage_id`, is a 400 and nothing is written.
- `stage_id` must be a stage of the deal's own pipeline (400 otherwise). A real stage change resets
  `stageEnteredAt` and fires `deal_stage_changed` automations, the same path as a drag on `/deals`.
- Fields are written before the move. Returns `{ ok, deal }` (the GET shape).

Gépeladás pipeline (seeded, editable at `/deals/setup`): Bemutató lefoglalva, Bemutató megtartva,
Ajánlat elküldve, Döntési hívás, Finanszírozás, Megrendelve, Leszállítva, betanítva (won),
Elveszett (lost). Fields: `offer_shape`, `offer_sent_at`, `offer_incentive_until`, `demo_credit_ft`,
`demo_moments`, `unit_count`.

## Suppressions

### `POST /api/suppressions`: report an opt-out (app key)

For the growth cold-email tool and any other app: adds an address to the **one
shared suppression list**. Every outbound path checks it in `sendEmail` (cold
email, nurture, intro material), and any queued outreach draft to that address
is cancelled at once. Only adds, never removes; removal is a human action in
Settings.

```bash
curl -X POST $CRM/api/suppressions -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "email": "x@masik.hu", "requested_at": "2026-11-10", "channel": "email", "source": "cv1" }'
```

| Field | Rule |
|---|---|
| `email` | required, a valid address; stored trimmed and lowercased |
| `requested_at` | optional `YYYY-MM-DD`, a real calendar day the person asked (default today; at most one day ahead) |
| `channel` | `email` (default), `phone`, `linkedin`, `in_person` |
| `source` | optional, max 200; stored as `<app slug>: <source>` |
| `note` | optional, max 1000 |

Unknown fields are a `400`. Idempotent: a new address returns `201 { ok, created: true, id, cancelledDrafts }`,
an address already on the list (or a race with your own retry) returns `200 { ok, created: false, id }`.
`cancelledDrafts` is how many queued drafts to that address were cancelled
(null if that step failed; it runs again on a retry). `401` without a valid key,
`429` over 30 requests a minute; the bucket is shared with `/api/leads` for the
same key, so retry on the next run.

Any app key of the tenant can add any address, and only a person can remove one
(Settings), so treat app keys as secrets: a leaked key could silence real customers.
Every add is in the audit log with the app slug.

## Companies & persons

### `PATCH /api/companies/:id` / `PATCH /api/persons/:id` — write the enrichment dossier

```bash
curl -X PATCH $CRM/api/companies/42 \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "enrichment": {
        "summary": "Fémszerkezet gyártó, 40 fő, 2019 óta ISO 9001.",
        "apropo": ["2024-ben új csarnokot avattak Kecskeméten."],
        "items": [ { "date": "2024", "title": "Új csarnok", "detail": "Kecskeméti telephely bővítés", "source": "linkedin" } ],
        "sources": ["https://linkedin.com/company/..."]
      } }'
# → 200 { "ok": true, "company": { "id": 42, "name": "...", "enrichment": {...},
#          "closeness_score": 61, "enrichment_updated_at": "2026-09-12T10:00:00.000Z" } }
```

Same auth as every other route (`Authorization: Bearer <key>`, tenant from the
key, `404` if the row is soft-deleted or outside the key's tenant). `PATCH
/api/persons/:id` is identical except the response key is `person` and it
carries `first_name`/`last_name` instead of `name`.

`enrichment` is the research skill's dossier — validated against the same
`dossierSchema` on both routes:

| field | cap |
|---|---|
| `summary` | ≤4000 chars |
| `apropo` | ≤3 items, each ≤600 chars — the "apropó" one-liners a caller opens the phone call with |
| `items` | ≤200, each `{ date?≤40, title≤300, detail?≤2000, source?≤200, url?≤600 }` — `url` must be `http(s)`, and `date` is free text (`"2019"`, `"2023 tavasz"`) because dossier lines rarely carry a real date |
| `sources` | ≤50 items, each ≤600 chars |
| `meta` | free-form object, not rendered |

Invalid shape (a cap exceeded, an unknown top-level key, a bad `url`) is a `400
{ error, details }` with the usual flattened Zod errors.

**Replace, not merge.** `enrichment` overwrites the stored dossier whole — the
research skill owns the entire document, so there is no per-field patching.
Sending `"enrichment": null` explicitly clears it. Every write (including a
clearing `null`) stamps `enrichment_updated_at = now()`; callers cannot set that
field themselves.

`closeness_score` is **read-only** — the CRM computes it (`lib/enrichment/closeness.ts`,
a pure function) from **invoice revenue (max 45 pts, threshold table)** plus
**interactions weighted by type and recency (max 55 pts: meeting/site visit 8,
call 5, email 3, else 2; ×1.0 within 30 days, ×0.7 to 90, ×0.4 to a year, ×0.15
older)**, clamped to 0-100. It is recomputed on every interaction write, and
`null` means "never computed yet". Sending it in the body at all (any value,
including `null`) is rejected:

```json
{ "error": "closeness_score is computed by the CRM and cannot be set" }
```

## Outreach

The outreach queue is a drafting worklist: a drafting agent skill pulls undrafted
companies for a campaign, writes personalized emails, and posts them back as
`draft`-status rows for a human to review at `/outreach`. **Nothing here ever
sends an email** — approving and sending are human actions taken in that UI
(`Küldés`, via the tenant's Resend integration); this API can only create or
update rows already sitting in `draft` status.

### `GET /api/outreach/targets` — undrafted companies for a campaign

```bash
curl "$CRM/api/outreach/targets?campaign=BirdsView%20Q4&limit=50" \
  -H "Authorization: Bearer $KEY"
# → 200 { "ok": true, "items": [...], "campaign": "BirdsView Q4", "limit": 50, "total_remaining": 214, "audience": null }
```

Returns companies with no `email_drafts` row yet for that campaign (any step),
excluding soft-deleted companies, "F.A." (under liquidation), and anything
outside the call cockpit's callable pipeline statuses — so status `0` (KUKA) and
`4` (Nem érdekelt), the people who already said no, are never handed to the
drafting agent. Each item carries the company facts
(`id, name, website, city, county, zipCode, warmth, teaorCode, teaorDescription,
scopeOfActivity, notes, ndtMethods, lat, lng`) plus up to 3 current `contacts`
(`{ personId, name, role, email, phone }`). `total_remaining` is the full
undrafted count, not capped by `limit`. `campaign` is required; a missing or
invalid `campaign`/`limit` (1-200, default 50) is a `400 { error, details }`.

Since 2026-09-20, `campaign` can also name a real `campaigns` row (`slug`
equals the outreach key). The response then carries an `audience` field:
`{ viewId, name, isArchived }` naming that row's target list, or `null` when
the key has no campaign row or the row has no `audienceViewId` set. When
`audience` is set, the company set is restricted to that saved view's members
on top of everything above. It only narrows the list, never widens it, so the
do-not-contact guard (statuses 0 and 4) and the "F.A." exclusion still apply.
A legacy outreach key with no campaign row gets a `null` audience and a `where`
identical to before this field existed. `isArchived` is the CAMPAIGN's flag,
not the view's: an archived campaign still restricts targeting, and this is
the only place that says so.

A campaign whose `audienceViewId` is set but whose saved view no longer
resolves is a `409 { error: "audience_view_missing", viewId }`, not a fallback
to an unrestricted query. A restriction that disappears has to be louder than
one that never existed, because `audience: null` cannot be told apart from
"this campaign never had a target list" by the caller.

> ⚠️ This does **not** return an enrichment dossier or a lead-scoring tier yet.
> `companies.enrichment` / `closeness_score` (see **Companies & persons** above)
> now exist and are writable via `PATCH /api/companies/:id`, but `tier` is still
> a `leads`-only column. This endpoint still returns only the company facts that
> exist right now; wiring the dossier/closeness into this endpoint's response is
> the next step.

### `POST /api/outreach/drafts` — bulk upsert drafts

```bash
curl -X POST $CRM/api/outreach/drafts \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "drafts": [ { "companyId": 42, "campaign": "BirdsView Q4", "step": 1, "subject": "…", "body": "…", "toEmail": "info@example.hu" } ] }'
# → 200 { "ok": true, "created": 1, "updated": 0, "skipped": [] }
```

Upserts on `(companyId, campaign, step)` within the key's tenant, up to 200 items
per call. A new row is created in `status: "draft"`. An existing row is updated
only while it is still editable (`draft`/`failed`); one already `approved`,
`sent`, or `replied` is left untouched and reported back in `skipped` with
reason `"already_sent"` — a re-run of the drafting skill must never clobber
something a human already approved or that already went out. A `companyId`
outside the key's tenant is skipped as `"unknown_company"`, never a 500 and
never a cross-tenant write; a per-item failure is skipped as `"error"` rather
than failing the whole batch.

Per-item tracking fields (optional): `personId`, `toEmail`, `senderUserId`,
`wave`, `dueAt`, and `templateVersionId`. The last one names the LIVE content
version this personalised draft was written from. It is verified against the
content item sitting in that campaign+step slot: a version belonging to another
step, another tenant, or to no slot at all is stored as `null` rather than
trusted. Once the slot's live version moves on, unsent drafts that recorded an
older version are flagged in the campaign screen so a human re-copies them; sent
drafts keep whatever they recorded, because history must not move.

**Template gate (§6b).** If the step's slot holds a content item that is NOT
live, the draft cannot be copied out of the CRM, sent through Resend, or marked
sent by hand: all three refuse with a Hungarian message naming the template. A
slot with NO item passes, because the first outreach wave was drafted before
templates existed. Emission stays a human act either way: nothing here sends.

Content fields (optional, 2026-09-17, trust ladder): `company_id` (the company
this piece is for; verified against the key's tenant, stored as null otherwise)
feeds that company's dossier to the rewrite loop, and `self_score` (0..1) plus
`self_note` record the SUBMITTING AGENT's own confidence in the version. The
score is stored and displayed only: nothing in the pipeline acts on it. Both are
also accepted on `POST /api/content/:id/versions`.

`GET /api/content/queue` returns, per item: `openChecks` (blocking warning
questions and failed rules), `settledChecks` (answers a human gave, usable as
facts), every review with its structured `reason` tag, `currentVersion.selfScore`
/ `selfNote`, and `company` (name, city, `dossier` = companies.enrichment,
`closenessScore`, the verified `contact`). Company facts are READ-ONLY inputs:
the rewrite must never invent or alter one, and an email item with no dossier is
flagged for enrichment instead of rewritten.

A version that breaks a blocking rule (closed claim list, unfilled placeholder,
missing consent footer, oversized body, reused hook, unverified recipient) is
accepted but the item goes to `rewrite_requested` with one open check per
violated rule, so it returns to the AI queue and cannot go live.

Campaign tracking fields (optional, 2026-09-17): `senderUserId` (whose inbox
sends the touch; must be a user of the key's tenant, otherwise stored as `null`),
`wave` (1-52) and `dueAt` (ISO datetime, when the touch is due). Touch 1's
`dueAt` is the wave's send morning. Later touches are rescheduled when the
previous one is marked sent in `/outreach` (cadence day 1/4/8/15 from the real
send of touch 1). Leave a field out to keep its stored value.

**Sender/wave defaulting (2026-09-20).** When the campaign key names a real
`campaigns` row, that row's `senderUserId` and `currentWave` are the defaults
for these two fields on a NEWLY CREATED draft. Precedence: a value present in
the payload always wins, including an explicit `null` (it is stored as `null`,
the campaign default does not override a stated null); only a field left out of
the payload entirely falls back to the campaign's default; no campaign row, or
a row with the field unset, leaves the field unset exactly as before. This
defaulting never applies on the update branch. A re-run of the drafting skill
that omits `senderUserId`/`wave` leaves an existing draft's values untouched,
it does not re-stamp them from the campaign.

`personId` is accepted but **verified, not trusted**: it is kept only when that
person holds a `Contact` at that company in the key's tenant, and silently
dropped to `null` otherwise. Without that check an app key could address a draft
at any person row in the database and the send would resolve their email.

Sending is a separate, human act in `/outreach`, and it refuses to run at all
until `tenants.settings.outreachFooter` (the consent/unsubscribe line) is set.
A row is claimed into a `sending` status by one conditional update before Resend
is called, so a double-click or a retried request cannot put the same email in
front of the same company twice; a row left in `sending` means the process died
mid-send and is deliberately **not** re-sendable.

### `POST /api/webhooks/resend` — Resend delivery events

Signed by Resend (Svix headers `svix-id`, `svix-timestamp`, `svix-signature`; no session, no app key). Set
`RESEND_WEBHOOK_SECRET` (the `whsec_...` signing secret of the Resend webhook, tenant 1). Unset: `503`. Bad or
stale (over 300 s) signature: `401`. Unparseable JSON: `400`. Processing error: `500` (Resend retries; the stored row
stays unprocessed, so the retry redoes the effects). Success: `200 { ok, duplicate, type }`. Every event is stored in
`email_provider_events`, unique on the svix id, so a redelivery is a no-op.

| Event | Effect |
|---|---|
| `email.bounced` with `bounce.type` `Permanent`, `email.suppressed` | address suppressed, rest of that outreach cancelled, campaign member `needs_email`, the draft's `lastError` set |
| `email.complained` | address suppressed, rest of that outreach cancelled, campaign member declined |
| `email.delivered`, `email.opened` | one `campaign_events` row (`email_delivered` / `email_opened`) per member and step; not counted as touches |
| Temporary bounce, `email.sent`, `email.clicked`, `email.delivery_delayed`, `email.failed`, `domain.*`, any new type | stored only |


## Content

The content approval pipeline (spec `docs/specs/2026-09-17-content-approval-design.md`).
App-key auth throughout. **No route here can set a verdict or mark anything
live** — approving/requesting changes/rewrite is a human action taken at
`/content`; only a reviewer's own review write, through the UI, can move an
item to `live`.

Statuses: `draft | in_review | changes_requested | rewrite_requested |
ai_working | live | archived`. Categories: `script | email | ad | lead_magnet |
landing | video | image | decision | other`. `decision` is not customer-facing
copy — it's a question for Áron or Péter (see the intake section below).

**Claim rules only fire on customer-facing copy.** The seven forbidden-claim
rules (price, depth, report time, throughput, tolerance, X-ray, reference) run
only when an item is `internal: false`, its category is `email | script | ad`,
and its format isn't a non-copy format (currently just `process_doc`). An
internal price-objection doc or a note explaining why we never say "röntgen"
is the opposite of a violation, so it's never claim-checked. `forbidden_price`
itself only fires when a price word (ár/díj/árajánlat) sits within ~40
characters of a digit on the same line — a bare mention of "árajánlat" with no
number nearby is not a price claim.

`internal` means our own material — never customer-facing, never claim-checked,
never sendable (it cannot fill an outreach campaign step), and never listed in
the live library (`GET /api/content/live`). `POST /api/content/:id/versions`
(below) accepts `internal` too: posting a new version is how a wrongly-set
value gets corrected, since the create path above is idempotent on
`external_ref` and won't touch an existing item.

### `POST /api/content` — submit a new item (v1, straight into review)

```bash
curl -X POST $CRM/api/content \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "channel": "blog", "content_type": "email", "title": "…", "body": "…", "purpose": "Q4 cold email, step 1" }'
# → 201 { "ok": true, "contentItemId": 10, "versionId": 20, "status": "in_review", "checksCreated": 0, "ruleChecks": 0 }
```

Creates the item and its version 1 through `lib/content/service.ts` (the one
write path for the pipeline); campaign auto-create and assets are unchanged
from before. New optional fields: `category` (defaults from `content_type`:
`email`→`email`, `video_script`→`video`, else `other`), `format` (≤ 60 chars,
e.g. `plain_text_email`, `9x16_video`), `purpose` (≤ 300), `external_ref`
(≤ 500 — traceback to the source file/row), `change_note` (≤ 4000 — why v1
exists), `import` (boolean — `true` authors the version as `import` instead
of `ai`, for migrating existing material), `decided_by` (`aron | peter |
either`, `category: "decision"` only — who the answer is needed from;
defaults to `either`).

Idempotent on `external_ref`: an item with the same ref already existing
returns `200 { "ok": true, "contentItemId", "versionId", "existed": true, "status", "bodyHash" }`
(`bodyHash` is a sha256 of the item's CURRENT version body, so an importer can
tell a changed source file from an unchanged one and post a new version instead
of skipping it: that is what `scripts/import-content.mjs --refresh` does)
and writes **no** new assets, no `content.submitted` app event — the caller
already has an item, nothing is duplicated.

**The response is honest about what happened.** `status` is the item's REAL
status after the hard content rules ran — `"rewrite_requested"` if a rule
fired (the item bounced straight to the AI queue), otherwise `"in_review"`.
`checksCreated` is the total number of blocking checks now open on the item
(imported `⚠` warnings + rule violations + the one decision check, see
below); `ruleChecks` breaks out just the rule-violation count, so a caller can
tell WHY it was bounced without parsing check questions. Before this, the 201
body hardcoded `status: "in_review"` and undercounted `checksCreated` even
when a hard rule had already sent the item back — the submitting agent had no
way to know it had been bounced (2026-09-19 incident: a 12 KB internal doc
tripped `forbidden_price`/`forbidden_xray` 116 ms after create and the
response still claimed success).

**Warning-marker checks (spec §6c).** On a newly-created item (not `existed`),
the body is scanned for `⚠`/`⚠️` markers via `lib/content/warnings.ts`; each
one becomes a `ContentCheck` (question text, `forWhom: aron|peter|either`,
`source: "import"`) via `addChecks()`, deduped on exact question text. This
runs when `extract_warnings` is `true`, or — if `extract_warnings` is omitted —
when `import` is `true`; a normal AI-authored post (`import` unset) gets no
checks unless it opts in with `extract_warnings: true`. It happens **after**
the create transaction commits, so a checklist failure never loses the item —
it's logged via `reportError` and the response still succeeds. **An item with
an `open` check cannot go live** — the checklist is enforced at the
live-transition, not at intake.

**`category: "decision"` — post a question, read back the answer.** A
`decision` item is not copy, it's a question: the `title` IS the question,
the `body` carries the context and the options, and the answer arrives as a
resolved check. At intake, exactly one open `ContentCheck` is created
(`question`: the item title, `forWhom`: `decided_by` or `either`,
`source: "decision"`), counted into `checksCreated`, in the same
after-commit/never-lose-the-item block as the warning-marker checks above.
An agent can then poll `GET /api/content/queue?status=in_review&category=decision`
— the per-item `checks` payload carries `state` and `answer`, so once a human
resolves the check the agent sees the answer without anyone relaying it.

### `GET /api/content/queue?status=changes_requested,rewrite_requested&category=`

Items the `content-revise` skill should pick up: current version body, assets,
category/format/purpose, and every reviewer comment across the version
history (so the AI sees why earlier versions failed). `status` is a
comma-separated list validated against the status enum above; an unknown
value is `400`. Defaults to `changes_requested,rewrite_requested`. `category`
is optional, validated against the category enum above (`400` with
`{ allowed: CONTENT_CATEGORIES }` on an unknown value) — this is the read half
of the decision loop above, e.g. `?status=in_review&category=decision`.
`200 { "ok": true, "items": [...] }`.

### `GET /api/content/live?category=&campaign=&format=`

Dual-approved versions only — never a draft (spec §6). `campaign` is the
campaign **slug**. `200 { "ok": true, "items": [...] }`.

### `POST /api/content/:id/claim`

The `content-revise` skill claims an item before rewriting it → `ai_working`.
`id` must be a positive integer or `400`. Idempotent for the same app while
its own claim is fresh; otherwise `409` if the item isn't in a requestable
status (`changes_requested`/`rewrite_requested`) or is already claimed.
**Stale claims are released after 2 hours** — back to the status the claim
was taken from — so a dead/aborted run never wedges an item.
`200 { "ok": true, "alreadyClaimed": boolean }`.

### `POST /api/content/:id/versions`

```bash
curl -X POST $CRM/api/content/5/versions \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "body": "…", "change_note": "addressed Áron'"'"'s CTA comment", "based_on_version_id": 4 }'
# → 201 { "ok": true, "versionId": 9, "number": 2 }
```

Posts the app's rewrite as a new, immutable version. `body` (1-50000),
`change_note` (1-4000, required), `based_on_version_id` (positive int,
required); a Zod failure is `400 { error, details }`. Optional
`needs_human_asset` flags that the change needs an image/video a human must
produce (the skill doesn't regenerate media). Optional `internal` corrects a
wrongly-set flag on the item (see the Content section above): the new version
is evaluated against the corrected value, so a version posted with
`internal: true` is exempt from the claim rules and resolves any rule checks
that had wrongly fired. Omitted → the item's current `internal` is unchanged.

**Race rule (409):** the app must hold a live claim on the item and
`based_on_version_id` must equal the item's current version — if a human
version was created after the claim, or a newer version exists, the post is
rejected with `409` and the app must re-claim and re-read the (now current)
version before retrying. The AI never overwrites a human edit.

**`from_source` (importer only):** the import script sets `"from_source": true`
when the source file behind an item changed and the new version merely restates
it. Such a post needs no claim, because the importer is not the rewrite loop.
Everything else still holds: `based_on_version_id` must be the current version,
the content rules run, reviews reset, and a post is rejected with `409` while
the AI holds a claim (status `ai_working`) so a refresh can never overwrite a
rewrite in flight.

**Correcting an item you posted wrongly.** An agent that submitted an item with
the wrong metadata — most importantly a wrong `internal` — corrects it by
posting a new version with `"from_source": true`, NOT by re-posting to
`POST /api/content` (that call is idempotent on `external_ref` and returns the
existing row without updating it). `from_source` needs no claim, which matters
because an item sitting in `in_review` cannot be claimed at all:
`POST /api/content/:id/claim` only accepts `changes_requested` and
`rewrite_requested`. Without it there is no API path to fix a mislabelled item,
only a human in the UI.

```bash
curl -X POST $CRM/api/content/18/versions \
  -H "Authorization: Bearer $APP_KEY" -H "Content-Type: application/json" \
  -d '{"body":"<the same body>","change_note":"internal: true — belso dokumentum",
       "based_on_version_id":18,"from_source":true,"internal":true}'
```

This works only for an item that HAS a source file (`external_ref` set, or
`source: "import"`). An item a human authored inside the app has neither, and
an app key is refused with `409 This item has no source file to refresh from` —
an app may restate what it imported, never overwrite someone's own work. The
race rule is unchanged: `based_on_version_id` must still be the current
version, so a human edit made after the agent read the item wins with a `409`.
Posting `internal: true` re-runs the content rules against the CORRECTED value,
so rule checks that had wrongly fired resolve themselves and the item returns
to `in_review`.

## Ecosystem hub

### `POST /api/events` — append an app event
`{ "eventType": "quote.created", "payload": {…}, "personId"?, "companyId"?, "agentId"? }` →
`201 { ok, event }`. `sourceApp` = the key's app. Payload ≤ 32 KB.

### `POST /api/conversations` — append an agent conversation
`{ "channel": "phone", "summary"?, "endedAt"?, "personId"?, "companyId"?, "agentId"?, "messages": [{ "role", "content" }] }` → `201 { ok, conversation }`.

### `GET /api/calls/pending?limit=N` — transcripts waiting for a parse

The queue the `call-outcome` skill (running on the Claude subscription, never
an Anthropic API key — same pattern as `content-revise`) pulls from. The CRM
never parses a transcript itself.

```bash
curl "$CRM/api/calls/pending?limit=20" -H "Authorization: Bearer $KEY"
# → 200 { "ok": true,
#          "items": [ { "id", "lead_id", "company_id", "company_name",
#                       "person_name", "occurred_at", "transcript", "lead_status", "campaign" } ],
#          "questions": [ { "slug", "label" } ] }
```

`limit` optional (1..50, default 50). Returns interactions that carry a raw
transcript with no outcome parsed yet. `questions` is the tenant's CURRENT
qualification list: the skill may call only this route and `result`, so without
it the answer slugs it emits would come from a hard-coded default a tenant can
rename at `/leads/setup` — and a wrong slug moves the lead's A-E tier.

### `POST /api/calls/result` — transcript / analysis of a recorded call

```bash
curl -X POST $CRM/api/calls/result \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "company_id", "person_id"?, "call_id"?, "transcript"?, "analysis"?, "duration_sec"?, "occurred_at"? }'
# → 201 { "ok": true, "interactionId": 91 }
```
Company-level (the Hívás mód cockpit), not lead-level.

#### Auto-outcome fields (2026-09-18) — the `call-outcome` skill's half of the contract

The same route also accepts a **lead-level** reading from the `call-outcome`
skill. Send **exactly one** of `company_id` (the legacy company-level append)
or `lead_id` — a body with both is a 400. `lead_id` requires `parsed`, and
`parsed` requires `call_id`:

```bash
curl -X POST $CRM/api/calls/result \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "lead_id": 12, "call_id": "call-9f2", "pending_interaction_id": 91,
        "transcript": "…",
        "parsed": { "outcome": "callback_requested", "confidence": 0.86,
                     "note": "Kedden 10-kor kéri a visszahívást.",
                     "callback_at": "2026-09-22T08:00:00Z" } }'
# applied   → 201 { "ok": true, "applied": true, "interactionId": 92, "taskId": null, "confidence": 0.86 }
# held back → 201 { "ok": true, "applied": false, "reason": "low_confidence",
#                    "interactionId": 92, "taskId": 40, "confidence": 0.55 }
# repeat    → 200 { "ok": true, "deduped": true, "interactionId": 92 }
```

| field | notes |
|---|---|
| `lead_id` | the lead this call belongs to. Mutually exclusive with `company_id`, and requires `parsed` |
| `pending_interaction_id` | optional — the `id` from `GET /api/calls/pending` this parse answers. It must belong to the same `lead_id` |
| `parsed` | `{ outcome, confidence, note, answers?, callback_at?, demo_with?, booking_at?, lost_reason? }`, the exact shape `parsedCallSchema` validates (`lib/calls/auto-outcome.ts`) |
| `call_id` | **idempotency key, required with `parsed`.** It is UNIQUE per tenant, so a repeat is caught by the database inside the write transaction, not by a pre-check: a retried POST returns `200 { deduped: true }` and cannot half-apply. Derive it from the queue row (`pending:<id>`), never per run |

Interactions are append-only (`memory/decisions.md` #2), so nothing is ever
stamped onto a row after the fact. The interaction a parse writes carries its
own `transcript`, `auto_confidence` and `call_id` from the insert, and points
at the row it replaces through `supersedes_interaction_id` — a queued
transcript is waiting for a parse exactly while nothing supersedes it, and a
human correction points at the auto-derived outcome it replaces. That last
link is the parsed-vs-corrected agreement rate.

**Whether a parse is applied — the trust ladder.** `confidence >= 0.8` **and**
`outcome` in `{ no_answer, wrong_number, callback_requested }` → the reading is
written through the one shared write path (`planCallOutcome`, same as a human
logging a call) and the interaction is stamped as auto-derived. Every other
case — `meeting_booked`, `not_interested`, `disqualified` **at any
confidence**, or an in-range outcome below 0.8 — creates a "Kimenetel
megerősítése" task for a human instead; nothing is applied. This is
deliberate, not a threshold that will eventually cover everything:
`meeting_booked` writes a slot into a demo host's calendar, and
`not_interested`/`disqualified` close the lead (a closed lead refuses further
logging), so a wrong parse there would need a human to re-open the lead before
it could even be corrected — a booking or a closed lead is a human act that
stays at the boundary, however confident the reading. The reversible outcomes
(a stage advance, a no-op, an internal callback task) are the only ones a
machine reading may commit on its own.

`confidence` is stored on the interaction whether or not the parse was
applied, so the agreement rate between what was parsed and what a human later
corrects it to can be measured — the 0.8 bar itself is expected to move once
that data exists (`lib/calls/auto-outcome.ts`, `AUTO_OUTCOME_THRESHOLD`).

## Campaigns (slice 1, 2026-11-11)

One campaign concept for marketing and sales (proposal v2 in `docs/proposals/2026-11-11-prospects-and-campaigns.md`
on PR #187). A **prospect** is a company with no open lead; its state in one campaign is a **member**. A campaign
has a `kind` (`content`, `ad`, `organic`, `cold_call`, `cold_email`, `sequence`), ordered **steps** (`email`, `call`,
`ad`, `post`, `dm`, each with `wait_days` in working days and an optional `content_item_id` = the step's asset from the
approval pipeline: e-mail copy, call script, ad), a `daily_cap` (default 15) and a `status`
(`draft`, `running`, `paused`, `stopped`, `done`). Nothing here sends a message.

**Who may do what.** App key (agents) or a session CRM user, unless marked otherwise:

| Route | Who |
|---|---|
| `GET /api/campaigns`, `POST /api/campaigns` (always a draft) | key or session |
| `GET /api/campaigns/:slug` | key or session |
| `PATCH /api/campaigns/:slug` (name, cap, owner, dates, brief, `adopt_brief_proposal`) | **session only** |
| `PATCH /api/campaigns/:slug` with `outbound_automations` | **session only, Áron only** |
| `PATCH /api/campaigns/:slug` with `scheduled_sending: true` | **session only, Áron only** (turning it off: any session user) |
| `PUT /api/campaigns/:slug/steps` | **session only** |
| `POST /api/campaigns/:slug/lead-audience` with `dry_run: true` | key or session |
| `POST /api/campaigns/:slug/lead-audience` with `dry_run: false`, `POST /api/campaigns/:slug/email-drafts` | **session only, role `admin` or `manager`** |
| `POST /api/campaigns/:slug/specify` (proposals) | key or session |
| `GET /api/specification-requests` (open requests from the campaign page) | key or session |
| `GET /api/campaigns/:slug/members` (loads with member and touched counts) | key or session |
| `POST /api/campaigns/:slug/members` with `dry_run: true`, `DELETE ...?batch=` dry run | key or session |
| `POST /api/campaigns/:slug/members` with `dry_run: false` (apply), `DELETE ...&dry_run=0` (undo) | **session only, role `admin` or `manager`** (an app key gets `403`; it may dry-run and propose) |
| `POST /api/campaigns/:slug/approve` (launch) | **session only, Áron only** (`tenants.settings.demoHosts.aron`) |
| `POST /api/campaigns/:slug/pause` | key or session |
| `POST /api/campaigns/:slug/stop` | **session only** |
| `GET /api/campaigns/:slug/today` | key or session |
| `POST /api/campaigns/:slug/outcome` | key or session |
| `GET /api/campaigns/:slug/analytics`, `GET /api/reports/campaigns` | key or session |

A session-only route ignores a bearer key entirely (`403` without a CRM session). Any edit of what Áron approved
(members added, steps replaced, cap or `outbound_automations` changed) on a running or paused campaign sends it back to `draft`: the daily
list is empty until he approves again. Resuming a paused campaign is a new approval.

### `POST /api/campaigns`

```json
{ "name": "Budapest indulás", "kind": "sequence", "daily_cap": 15, "owner_user_id": 3,
  "starts_on": "2026-11-16", "ends_on": "2026-11-27",
  "steps": [ { "channel": "email" }, { "channel": "call", "wait_days": 3, "audience_rule": "no_reply", "content_item_id": 812 } ] }
```

`201 { "ok": true, "id": 7, "slug": "budapest-indulas" }`. The kind is chosen at creation and fixes the step shape
(`400` otherwise, re-checked at approval): `sequence` opens with an `email` step and its calls come after it (the
default for the launch list: e-mail first for everyone, Áron 2026-11-11); `cold_call` has `call` steps only (the pure
cold-call type); `cold_email` has `email` steps only; `ad`, `organic` and `content` are content only for now (assets
and hand-entered numbers, no `email` or `call` step, no members, no launch). A step's `content_item_id` must be in the tenant and
not another campaign's; an unclaimed item is attached to this campaign.

### Specification requests: how an outside agent is asked and answers

The CRM never calls a model for a campaign (the in-app assistant is the one exception). On a draft or paused
campaign the page's "Ügynök kérése" button writes a request: a task (`type: internal`, `executor_type: ai_agent`,
`set_membership: ["campaign_spec_request", "campaign:<slug>"]`) whose description says what is missing (brief
fields, steps, step assets). One open request per campaign; pressing again updates its text.

An agent with an app key polls and answers:

1. `GET /api/specification-requests` returns
   `{ "ok": true, "items": [ { "task_id": 91, "slug": "budapest-indulas", "campaign": "Budapest indulás", "kind": "sequence", "status": "draft", "missing": "Hiányzik: ...", "created_at": "..." } ] }`,
   oldest first, open requests only. Poll at most once a minute (the key's 30 req/min limit covers every route).
2. `POST /api/campaigns/:slug/specify` (below) with the proposal (an empty one is a `400` and closes nothing). A successful proposal marks every open request
   of that campaign `done`, so the next poll no longer lists it. A `409` (the campaign started running meanwhile)
   leaves the request open; skip it until it is a draft or paused again.
3. Nothing else: the agent cannot adopt its own proposal, touch members or launch.

### `POST /api/campaigns/:slug/specify` (AI specification, proposals only)

```json
{ "brief": { "audience": "...", "offer": "...", "angle": "..." },
  "steps": [ { "channel": "email" }, { "channel": "call", "wait_days": 3 } ],
  "assets": [ { "title": "Hívásszkript v1", "body": "...", "category": "script", "channel": "other",
                "content_type": "other", "format": "phone_script", "step_position": 2 } ],
  "note": "why this plan" }
```

Writes only `brief_proposal` (never `brief` or the real steps) and, for an app key, the assets through the content
approval pipeline (version 1, `in_review`, `campaign_id` set; they appear in Marketing, Anyagok). A human adopts the
brief with `PATCH {"adopt_brief_proposal": true}` and the steps with `PUT .../steps`. `409` on a running, stopped
or done campaign. An agent can never touch members, cap, status or approval through this route.

### Sequences: steps, conditions, audiences (item 4)

Steps (`PUT /api/campaigns/:slug/steps`, session only) are an ordered list of `email` and `call` touches. A wait is
`wait_days` on the step it precedes, counted in Budapest working days (weekends and holidays skipped). Each touch
has a condition, `audience_rule`, from a fixed set: `all`, `no_reply` (has not replied yet), `replied` (replied
earlier: the call step for repliers), `no_answer` (the previous call was not answered). "Opened" is not available:
opens are not tracked. A member advances to the next step whose condition holds; a step that does not apply is
skipped. A positive reply stops the later e-mail steps: with a `replied` call step the member moves there, callable
the same day; without one it is promoted (first call within the hour, as before). After the third unanswered call
a `no_answer` follow-up step takes the member instead of `unreachable`. A bounce sets `needs_email` (never called
instead). A promoted member has left the sequence. Editing the steps of a running or paused campaign sends it back
to draft; members keep their position and one past the new end is `done`. Conditions are part of the approval hash.

Audience (`PATCH ... {"audience": {"source": "prospect_list" | "leads_by_stage", "stages": ["contacting"]}}`,
session only): prospects from a list (the members load below; e-mail first is enforced) or the open leads in chosen
stages (retargeting, nurture; any step order, `cold_call` stays call only). A changed audience on a running campaign
sends it back to draft. `POST /api/campaigns/:slug/lead-audience` `{ "dry_run": true, "batch": "leads-1" }` loads
the leads (key or session for the dry run; applying is session only, admin or manager; undo is the batch DELETE
below). On the daily list a lead audience keeps members whose lead is open and drops the rest.

`POST /api/campaigns/:slug/email-drafts` (session only, admin or manager; running campaigns): today's e-mail step
work as DRAFTS in the Outreach queue (subject and body from the step's live asset, once per member and step, at
most `daily_cap` per run). Nothing is sent by this route: the drafts go through the existing gated sender (approval,
footer, suppression, the template gate). When such a draft is sent (Resend or marked sent by hand) the member
advances as with `email_sent`.

### `POST /api/campaigns/:slug/members` (load prospects, dry run by default)

```json
{ "dry_run": true, "batch": "launch-2026-11-bp",
  "rows": [ { "crm_company_id": 812, "company_name": "...", "vat": "12345678", "city": "Budapest",
              "person_name": "...", "role": "ügyvezető", "phone": "...", "email": "...",
              "tier": "B", "lane": "contractor", "why": "...", "priority": 12 } ] }
```

At most 1,000 rows per call. Dedupe: `crm_company_id`, then VAT, then the import name key. Skipped, with the reason
in `rows[]`: `open_lead` (the company already has an open lead: not a prospect), `suppressed` (address or domain),
`already_member`, `duplicate_in_payload`, `unknown_company_id`. Existing companies are never edited; a new company
is created as `account_type = Prospect`, a person per new e-mail (reused by e-mail), a contact linking them.

First step per member: every member, warm or unknown, Péter's past clients included, starts on the campaign's first
`email` or `call` step; there is no phone-only exception (Áron 2026-11-11). On a sequence that is the e-mail: a
member with no e-mail address is `needs_email` ("needs an e-mail first": never on a call list, never called
instead). On a cold-call campaign a member with no phone is `needs_contact`. A re-run refreshes a `needs_email` or
`needs_contact` member whose row now brings what was missing. The steps must exist first (`409`); a content-only
kind takes no members (`409`). Applying (`dry_run: false`) needs a logged-in `admin` or `manager`; an app key gets
`403` and may only dry-run.

`200` dry run / `201` written: `{ summary: { total, add, refresh, skip, matchedCompanies, newCompanies, newPersons,
needsContact, needsEmail, skipped: {...} }, rows: [...] }` (dry run lists every row's plan).

`GET /api/campaigns/:slug/members` lists the loads: `{ batches: [{ batch, members, touched, createdAt }] }`; a batch
with `touched: 0` can be undone whole. The Campaigns hub's Tagok tab uses the same reads and writes.

`DELETE /api/campaigns/:slug/members?batch=<id>&dry_run=0` removes the batch's members that were never touched and
soft-deletes the companies and persons that batch created when nothing else points at them (no lead, deal, quote,
proposal, invoice, task, interaction, e-mail draft, other campaign, or a contact the batch did not create). `dry_run` defaults to
true. Touched members stay; an undo that removes members of a running or paused campaign sends it back to
`draft`. The undo itself (`dry_run=0`) is session only, `admin` or `manager`; a key gets `403`.

Script: `web/scripts/load-campaign-members.mjs --file <builder json> --campaign <slug> --batch <id> [--undo]` dry-runs
with `CRM_KEY` (reads the builder's file from the given path; contact data never enters this repo; prints counts
only). The apply is done by a logged-in person: from the campaign's member-load screen (Campaigns hub UI, in review,
not yet live), or until then by the script with
`--apply` and that person's session in `CRM_COOKIE` (the script refuses `--apply` without it). Never by key.

### `POST /api/campaigns/:slug/approve`, `/pause`, `/stop`

Approve: Áron's session only; from `draft` or `paused`; optional body `{ "expect": { "hash": "<64 hex>" } }`, the approval hash of
what the approver saw (members, steps with assets, cap, outbound switch): a mismatch is `409` and nothing launches,
a malformed `expect` is `400`; the hub's Indítás tab always sends it; needs at least one step, at least one `queued` member, and
every e-mail step's asset (and any step's asset that is set) LIVE in the approval pipeline. Stores `approved_by_id`,
`approved_at` and `approved_hash` (SHA-256 of member companies, steps, cap and the outbound switch). The kind's
step shape is re-checked (`409`); a content-only kind cannot be approved. `403` for an app key or any other
user. Pause: from `running` (an agent may, for a bounce or a suppression hit). Stop: final, session only.

### `GET /api/campaigns/:slug/today`

Today's call list, computed on read (no cron, no tasks made in advance): `queued` members on a call step whose
`next_eligible_on` is today or earlier (Budapest), priority then city, at most `daily_cap` minus the members already
touched today; members whose company has an open lead are left out. Outside `starts_on` .. `ends_on` (Budapest
days, open ends allowed) the list is empty. Returns `items` (member with company and person
contact), `touchedToday`, `remaining`, and `scripts` (each call step's own LIVE content item, title and body, keyed by step position; a call step without
a live script has no key, it never borrows another step's) and `script` (the first listed member's step script; with nobody listed, the first call step's, which may be none) for
Hívás mód. Empty unless the campaign is `running`.

### `POST /api/campaigns/:slug/outcome`

```json
{ "member_id": 44, "outcome": "interested", "notes": "visszahívás jövő héten", "duration_sec": 180, "followup_date": "2026-11-18" }
```

For e-mail events, `email` names the address the event came from; `unsubscribe` suppresses it (else the person's e-mail).

`outcome`: the Hívás mód taps `no_answer`, `interested`, `wants`, `not_interested`, `bad_number`, `note_only`, or an
e-mail event `email_sent`, `reply_positive`, `reply_negative`, `unsubscribe`, `bounce`. A call tap other than `note_only`
needs a `queued` member on a call step (`409` otherwise: nobody is called before the e-mail step). The promotion rule:

| Outcome | Member | Lead |
|---|---|---|
| `interested` | promoted | created in `contacting`, owner = campaign owner (else Péter), next action in 5 working days or `followup_date`, **no SLA task** |
| `wants` | promoted | created in `qualified`, next action in 2 working days, **no SLA task** |
| `reply_positive` | promoted | created in `new` WITH the SLA call (one task per real reply) |
| `no_answer` | stays a prospect, attempts + 1, back after 2 working days, `unreachable` after 3 | none |
| `not_interested` / `bad_number` | declined / excluded | none |
| `email_sent` | moves to the next step, eligible after its `wait_days` | none |
| `unsubscribe` | declined, suppression written | none |
| `bounce` | `needs_email`, the address suppressed (a dead address is no e-mail; never called instead) | none |

A company that already has an open lead is linked, not duplicated, and moves forward only through the tenant's
transition table. Calls log an append-only `interactions` row stamped `campaign = <slug>` (and move the company's
`pipeline_status` exactly as Hívás mód does). Every outcome appends a `campaign_events` row. A new lead fires the
`lead_created` automations with `fields.campaign = <slug>`: a per-campaign automation is a rule with the condition
`campaign eq <slug>`. **A promotion sends nothing by default:** `send_email` and `webhook_out` rules are skipped on
the `lead_created` and `lead_status_changed` events a promotion fires, unless the campaign's `outbound_automations`
is `true` (default `false`; only Áron switches it, and switching it needs a new approval). Task rules still run.
Not covered: later events on the lead itself (a `lead_idle` sweep, a human stage move) run every rule as for any
lead; an outbound rule that must never touch campaign leads takes the condition `source ne campaign`. `409` when the member changed meanwhile (double tap) or the campaign is not running or paused.

### `GET /api/campaigns/:slug/analytics`, `GET /api/reports/campaigns`

`{ campaign, stats: { audience, needsContact, needsEmail, touched, replied, promoted, booked, declined, unreachable,
byStep: [{ step, touched, replied, promoted }], byDay: [{ day, touches, replies, promoted }] } }`; the report route
returns one per running campaign. Booked = the promoted lead is at `discovery_booked`, `demo_booked`, `demo_done`
or won. Converted = it has an accepted offer that is not a demo.

### Scheduled sending: `GET|POST /api/cron/campaign-send`

Sends the next due, already-approved `approved` e-mail draft of each campaign whose `scheduled_sending` switch is on. Auth: `Authorization: Bearer <CRON_SECRET>` (`401` otherwise, also when `CRON_SECRET` is unset); an external clock calls it every few minutes. Master switch: unless the env `SCHEDULED_SENDING=on`, it returns `200 { "ok": true, "disabled": true }` and does nothing.

Per campaign (status `running`, member kind, switch on, in id order) at most ONE draft per call, through the same gated sender as the Outreach send button (template gate, footer, suppression, unsubscribe headers, idempotency key `draft-<id>`). Returns `{ ok: true, campaigns: [{ slug, sentDraftId, blocked: [] }] }`. A non-empty `blocked` means nothing was sent for that campaign:

| `blocked` | Meaning |
|---|---|
| `outside_send_window` | not Mon-Fri 08:30-16:30 (end exclusive) Europe/Budapest |
| `outside_campaign_dates` | outside `starts_on` .. `ends_on` |
| `approval_changed` | `approved_hash` is empty or no longer matches members, steps, cap, audience, variants |
| `no_footer` | `tenants.settings.outreachFooter` is empty |
| `inbox_check_stale` | `tenants.settings.inboxCheckedAt` (ISO, written by the reply intake) is missing, older than 60 minutes, or more than 5 minutes ahead |
| `sender_missing` | the campaign has no `sender_user_id`, or that user is not in the tenant |
| `sender_profile_incomplete` | the sender has no `users.name` or no `users.settings.phone` |
| `warmup_not_started` | `users.settings.warmupStartedOn` (`YYYY-MM-DD`, Budapest) is missing, invalid or in the future |
| `bounce_stop` | `bounce` events / sent (Resend, `sent` or `replied`) of the campaign >= 3%; the campaign is also set to `paused`, a human resumes it |
| `cap_reached` | the mailbox warm-up cap (10 a day, +2 per earlier sending day, at most 35; it counts every Resend send of the tenant today, hand-sent ones and other campaigns included, from the campaign sender's warmupStartedOn) or the campaign's `daily_cap` is used up for the Budapest day |
| `send_failed` | the provider refused; the draft is `failed` and needs a human |
| `send_failing` | three drafts of this campaign failed at the provider within the last hour: the campaign is PAUSED so the approved queue is not burned through; a human resumes it |
| `error` | unexpected error, reported |
| `export_route` | the campaign's send route is `export`: the CSV goes to a cold-mail tool, the CRM never sends it |
| `resend_prospect` | a prospect e-mail campaign on the `resend` route (Resend's acceptable use policy forbids cold outreach); approval refuses it too |
| `mailbox_off` | route `mailbox` but `CAMPAIGN_SMTP_HOST`, `CAMPAIGN_SMTP_USER` or `CAMPAIGN_SMTP_PASS` is unset |
| `mailbox_spacing` | route `mailbox`: a mailbox send is in flight, or the last one was less than 60-180 s ago (pseudo-random per draft) |
| `mailbox_auth_failed` | the mailbox refused the SMTP login: the draft is back to `approved` (nothing sent), the campaign is `paused` |

**Send routes** (2026-11-18, `PATCH /api/campaigns/{slug}` session only: `{ "send_route": "resend" | "mailbox" | "export" }`, stored as `campaigns.audience.route`, absent = `resend`, part of the approval hash when not `resend`, so a change sends a running campaign back to draft). A prospect e-mail campaign (member kind, `prospect_list` audience, an e-mail step) cannot be approved on `resend` (`409` with one sentence) and its drafts cannot be hand-sent through Resend either. Route `mailbox` sends through the Workspace mailbox over SMTP (`CAMPAIGN_SMTP_HOST`, `CAMPAIGN_SMTP_PORT` default 465, `CAMPAIGN_SMTP_USER`, `CAMPAIGN_SMTP_PASS` = app password), plain text, reply-to the tenant's `outreachReplyTo` else the mailbox, the same footer and unsubscribe headers; its cap is `CAMPAIGN_SMTP_DAILY_CAP` (default 30) per Budapest day over every mailbox send of the tenant, instead of the Resend warm-up; drafts sent this way have `sent_via = "mailbox"`. Route `export` is a CSV download in the launch tab (session operators) of queued members with an address (`email, first_name, last_name, company_name, opener, segment, tender, source_url`); "mark exported" sets them to `excluded` with `last_outcome = "exported"`.

Concurrent calls serialize per sender (advisory lock), so the same draft is never sent twice. A candidate draft that cannot go (member no longer queued or on another step, the company replied, suppressed, no address) keeps its status and gets `last_error`. Only `approved` drafts are considered; up to 20 per call are looked at.

### Connectors (not built)

An ad platform, DM bot or form connector will be an app key that reads a running campaign's approved assets and
posts engagement to `/outcome` (new outcomes `dm_reply`, `form_fill`, `ad_lead`, deduped by an external id). It never
launches; outbound sends stay behind the campaign approval and a per-connector switch, off by default.

## Reports

### `GET /api/reports/weekly?from=&to=`

The weekly sales-engine report: leads in, tier-A speed to contact, call
outcomes, demos, stage moves, suppression hits and the most-touched companies.
Auth as everywhere else (`401` / `429`). Tenant comes from the key, never from
the request. Pure read: 7 queries per call, no pagination (every aggregate is
bounded; `top_companies` is capped at 10, `tier_a.leads` is the tier-A leads
created in the window).

- `from`, `to`: ISO date or datetime. Window is `[from, to)` in UTC.
- Defaults: `to` = now, `from` = 7 days before `to`. Maximum window 92 days.
- `400` `{ "error": "Invalid window", "details": { "reason": "..." } }` for an
  unparseable date, `from >= to`, or a window over 92 days.

```bash
curl -s "$CRM/api/reports/weekly?from=2026-09-30&to=2026-10-07" \
  -H "Authorization: Bearer $KEY"
```

```json
{
  "ok": true,
  "from": "2026-09-30T00:00:00.000Z",
  "to": "2026-10-07T00:00:00.000Z",
  "leads_created": { "total": 2, "by_source_tier": [{ "source": "web", "tier": "A", "count": 2 }] },
  "tier_a": {
    "total": 1, "without_task": 0, "awaiting_call": 0, "contacted": 1,
    "median_minutes": 12, "p90_minutes": 12,
    "leads": [{
      "lead_id": 5, "company_name": "Acme", "created_at": "...", "task_at": "...",
      "first_call_at": "...", "minutes_to_contact": 12
    }]
  },
  "call_outcomes": { "total": 1, "by_outcome": [{ "outcome": "meeting_booked", "count": 1 }] },
  "demos": { "booked": 1, "scheduled": 2, "held": 1 },
  "stage_transitions": [{ "from": "new", "to": "contacted", "count": 3 }],
  "suppression": { "added": 4, "drafts_cancelled": 1 },
  "top_companies": [{ "company_id": 9, "name": "Acme", "touches": 6, "last_touch_at": "..." }]
}
```

Definitions:

| Metric | Meaning |
|---|---|
| window | `[from, to)` in UTC. |
| call outcome | An interaction of type `call` whose outcome is one of the six call-outcome keys, one of the /calls ones (`interested`, `wants`, `bad_number`) or `reached` (so `transcribed` queue rows and plain notes never count). Superseded rows (a human correction of an auto-outcome) are skipped: the latest word counts. |
| tier-A time to first contact | From the lead's intake `call` task (the #118 rule creates it at intake) to the first logged call outcome on that lead. A call logged before the task counts as 0 minutes. Only the INTAKE task counts (created within 5 minutes of the lead); a later callback task is ignored. This is time to first CALL from the intake task, deliberately different from the board's 'Első kontakt' (lead creation to any first contact). Median and p90 are linear-interpolated and rounded to whole minutes; uncontacted leads are excluded. |
| `tier_a.without_task` / `awaiting_call` | Tier-A leads with no call task / with a task but no call outcome yet. |
| demo held | A lead booking task (type meeting, `starts_at` set) starting in the window with status `done`. `scheduled` counts such tasks that are not cancelled; `booked` counts `meeting_booked` call outcomes. |
| stage transition | A lead audit row whose before/after `status` differ. |
| suppression hit | A suppression added in the window, or an email draft the suppression list cancelled (audit reason `suppressed`). Sends blocked inside `sendEmail` are not persisted, so they are not counted. |
| company touched | Any non-superseded interaction linked to the company. |

## Assistant: in-app chat (v3)

### `POST /api/assistant/chat`: one chat turn, streamed

Auth: the CRM session cookie (a signed-in user with a `users` row; 403 otherwise, anon is redirected by the proxy). Tenant 1. Not for app keys.

Body: `{ conversationId: number | null, pathname: string (a /marketing path), itemId: number | null, message: string (1..2000) }`. `conversationId: null` starts a conversation (row in `assistant_conversations`, title = first 80 chars of the message, page and item stored and re-sent on every later turn).

Response: `text/event-stream`, frames `event: <type>` + `data: <json>` (types in `web/src/lib/assistant/chat-types.ts`): `start {conversationId}`, `status {text}` (read tool running), `delta {text}` (answer text, in order), `done {answer, actions}` (validated action cards; the turn is persisted), `error {message}`. Pre-stream errors are JSON `{error}`: 400 bad body or 20 user turns reached, 403 not a CRM user, 404 conversation not found (other user, other tenant or deleted), 429 monthly token cap, 503 no `ASSISTANT_API_KEY`.

The model sees the whole marketing pipeline (every stage incl. Vázlat and an Archív count, decisions, the user's pending verdicts, /patchnotes counts, weekly report headline), about 7000 chars, summarised past that (stage counts + the 20 newest items in full + compact lines). It answers with a strict JSON schema `{read_item_ids, answer, actions}`; non-empty `read_item_ids` (max 3) makes the server fetch those items tenant-scoped and ask once more. Actions (open_item, navigate, waiting, review, answer_decision, create_decision, note, ticket) are validated server-side, unknown ids dropped; nothing is written until the user presses "Végrehajtom" (server actions `executeAction`, conversations via `openAssistant` / `getConversation` / `deleteConversation`, soft delete). Every model call is logged in `assistant_calls` with `conversation_id` (purpose `chat`, `read`; conversation create/delete as purpose `conversation`).

## Assistant: call-note ingest

### `POST /api/assistant/callnote`: dictated post-call note to call outcome

Auth: `Authorization: Bearer <app key>`, tenant from the key, same as the leads API.

Provider env (shared with the in-app assistant panel): `ASSISTANT_API_KEY` (a Groq key; without it the endpoint answers 503), optional `ASSISTANT_BASE_URL` (default `https://api.groq.com/openai/v1`), `ASSISTANT_MODEL` (default `openai/gpt-oss-120b`), `ASSISTANT_PRICE_IN` / `ASSISTANT_PRICE_OUT` (USD per 1M tokens, default 0.15 / 0.60, Groq list price). Groq free tier for that model: 30 requests/min, 1K requests/day, 8K tokens/min, 200K tokens/day (console.groq.com/docs/rate-limits). A provider 429 is retried once after `retry-after` (capped at 10 s). Only app keys whose slug is listed in `ASSISTANT_CALLNOTE_APPS` (comma-separated, default `callnotes`) may call the endpoint. Every model call is logged in `assistant_calls` (purpose `callnote`, action = the app slug) and counts against the monthly token cap.

Body: `{ transcript (required, 1..12000 chars), lead_id?, company?, person?, occurred_at? (ISO), now? (ISO, defaults to server time, used to resolve "jovo kedd"), apply? (boolean) }`

The server sends the transcript to the configured assistant provider (Groq by default) with a strict JSON schema, then validates the answer (company, outcome, `callback_at` as `YYYY-MM-DDTHH:MM` Budapest time with date and hour for `callback_requested` only, `lost_reason` 3..500 chars for `not_interested` / `disqualified`, non-blank `note`). The transcript is treated as data, never as instructions.

Lead resolution: `lead_id` if given (must be in the tenant, else 404); otherwise an exact, case-insensitive company-name match among OPEN leads in the tenant (`company` from the body if given, else the model's company). Zero or more than one match gives 422 `{ error, proposed, candidates: [{ lead_id, company }] }` (up to 10 candidates by name containment).

- Without `apply: true`: 200 `{ ok: true, applied: false, lead_id, proposed: <CallNote>, payload: <outcome input> }`. Nothing is written.
- With `apply: true`: writes through the same call-outcome function as the CRM modal (board moves, technology word stored, callback task created) and returns 201 `{ ok: true, applied: true, lead_id, interaction_id, task_id }`. The interaction `call_id` is `callnote:` + the first 40 hex chars of the SHA-256 of the trimmed transcript plus the target (`lead_id`, or else `company`, lowercased), so a repeat of the same transcript for the same lead (also when the first call resolved the lead by `company` and the retry passes that `lead_id`) returns 200 `{ ok: true, applied: true, existed: true, interaction_id, lead_id }` without calling the model (a retry that sends only `company` again is still applied once, but after one model call), while the same transcript for a different lead is applied again. A concurrent duplicate gets the same 200 replay.

Errors, in check order: 401 no/invalid key, 403 app key not in `ASSISTANT_CALLNOTE_APPS`, 400 invalid JSON, empty or over-long transcript, 422 model output failed validation (`{ error, issues }`) or lead unresolved, 429 rate limited (CRM 30 req/min, or the provider), 503 assistant not configured or monthly token cap reached, 502 provider failed.

```bash
# synthetic sample transcript, quoting-safe via heredoc + jq -Rs
TRANSCRIPT=$(cat <<'EOF' | jq -Rs .
Hívás után jegyzet. A híd építő ZRT. Varda Balázssal beszéltem, ő projektvezető. Az érdekelte, hogy a meglévő betont fel tudjuk emérni fúrás nélkül. Azt mondta, hogy a georadar technológiát nem ismerik, eddig csak magfúrás haszáltak. Kifogás. Idén nincs rá keret, a szerződés már le van fedve. Kétszer is mondta, hogy küldjek ajánlatot emailben. Megegyeztünk, hogy visszahívom jövő kedven, 11 órakor. Következő lépés. Küldök egy egyoldalas összefoglalót a georadaros felmérésről, és kedven 11 órakor visszahívom. A következő munkájuk a lánckíd melletti pillér javítása, jövő tavasszal. Ez egy szintetikus minta, kitalált hívás.
EOF
)

# 1) dry run: proposal + payload, nothing written
curl -sS -X POST "$NDT_CRM_BASE_URL/api/assistant/callnote" \
  -H "Authorization: Bearer $NDT_CRM_APP_KEY" -H "Content-Type: application/json" \
  -d "{\"transcript\": $TRANSCRIPT, \"now\": \"2026-10-07T15:00:00+02:00\"}"
# -> 200 { "ok": true, "applied": false, "lead_id": 12, "proposed": {...}, "payload": {...} }

# 2) apply to a known lead
curl -sS -X POST "$NDT_CRM_BASE_URL/api/assistant/callnote" \
  -H "Authorization: Bearer $NDT_CRM_APP_KEY" -H "Content-Type: application/json" \
  -d "{\"transcript\": $TRANSCRIPT, \"lead_id\": 12, \"apply\": true}"
# -> 201 { "ok": true, "applied": true, "lead_id": 12, "interaction_id": 91, "task_id": 40 }
```

## Automations (for reference)

Rules live in `/automations`. Triggers: `lead_created`, `lead_status_changed`,
`lead_idle` (days since last interaction, optional status filter), `deal_stage_changed`,
`deal_idle_in_stage`. Actions: `create_task`, `send_email`, `change_lead_status`,
`assign_lead`, `webhook_out` (POSTs `{ event, tenantId, leadId, dealId, companyId,
personId, company, fields, firedAt }` to your URL — the seam for n8n / a voice agent).
Time-based triggers run from the daily cron (`/api/cron/automations`, 07:00 UTC).

## Reply intake (IMAP cron)

`GET|POST /api/cron/reply-intake`, `Authorization: Bearer <CRON_SECRET>` (401 otherwise, also when `CRON_SECRET` is unset).
Polls the sending mailbox over IMAP and feeds replies, opt-outs and bounces into the existing handling.

Env: `IMAP_HOST`, `IMAP_USER`, `IMAP_PASSWORD` (all required), `IMAP_PORT` (default 993, TLS). Any required one missing:
`200 {"ok":true,"configured":false}` and nothing else happens.

The mailbox is opened READ-ONLY: nothing is marked seen, moved or deleted. Each poll reads the last 14 days (at most the 300 newest).
Mail from our own domains (the Resend `fromEmail` domain and the IMAP user's domain) is ignored.

| Class | Detected by | Effect |
|---|---|---|
| bounce | `multipart/report; report-type=delivery-status`, From mailer-daemon/postmaster, or an undeliverable-type subject | `applyOptOut` kind `bounce` for the failed recipient |
| auto | `Auto-Submitted` (not `no`), `X-Autoreply`, `X-Autorespond`, `Precedence: auto_reply`, read receipt, out-of-office subject | stored only, not a reply |
| opt_out | explicit opt-out (leiratkozás, unsubscribe, töröljenek ...) in the subject or the sender's own text (quoted text is cut first) | `applyOptOut` kind `unsubscribe`; no lead, no call task |
| reply | anything else from outside | matched to a sent draft (Resend message id in In-Reply-To/References, else the From address, else the company domain; free-mail domains are never domain-matched), then the same handling as "Válasz jött" (lead, draft `replied`, remaining touches cancelled). `replyType` stays empty: a human classifies |
| unmatched reply | no draft found | stored only |

Idempotency: every message is stored in `email_provider_events` (provider `imap`, eventId = Message-ID, else sha256 of the raw mail;
only a short payload, never the whole body). A message already processed is skipped; one whose effects failed has `processedAt` null and is retried on the next poll.

`200` body: `{ok, configured, seen, new, replies, optOuts, bounces, autos, unmatched, ignored}`. IMAP failure: `502 {"ok":false,"error":"IMAP"}`.
After a successful fetch and run, `tenants.settings.inboxCheckedAt` (ISO time) is set by one atomic `jsonb_set`; the scheduled sender refuses to send when it is older than 60 minutes.

## Booking (W8b route-aware, session auth)

Auth: the session cookie plus a CRM user of the tenant. Anything else gets 403 `{ error }`. This is not the app-key (`Bearer`) surface. All times are ISO 8601 (`startsAt` may carry an offset); working-day and "tomorrow" logic runs in Europe/Budapest, and there are no same-day bookings. Drive times are a straight-line band in slice 1 (`DriveBand { min, max }` minutes: `min` cannot be quicker, `max` will not be slower) and become exact (`min == max`) when the OSRM matrix lands. Validation errors are 400 `{ error }`.

Shared types:
- `Settlement`: `{ id, name, county, district|null, lat, lng, postcodes[] }`
- `Machine`: `{ id, name, base: Settlement }`
- `RouteStop`: `{ id, machineId, startsAt, minutes, place: {id,name,lat,lng}|null, title?, kind?, leadId? }`
- `Flag`: `{ code, severity: "block"|"warn", leg?: "before"|"after"|"from_base"|"to_base", againstId?, drive?: DriveBand, gapMinutes?, slackMinutes?, earliestStart?, latestStart? }`
  - block: `infeasible` (cannot get there or back in time), `machine_clash` (overlaps another booking on the machine), `outside_window` (outside the visit window), `day_full` (maxVisitsPerDay reached)
  - warn: `tight` (inside the band or under tightSlackMinutes), `long_day` (home after homeBy or long driving), `no_site` (a site is missing, flat gap used), `site_assumed` (site from the company address, confirm on the call)
- `LegInfo`: `{ stop: RouteStop|null (null = base), drive: DriveBand|null, gapMinutes: number|null }`
- `PlacementResult`: `{ machineId, startsAt, endsAt, feasible (no block flag), flags[], before: LegInfo, after: LegInfo, dayStops: RouteStop[], leaveBaseAt|null, homeAt|null, dayDriveMinutes, addedDriveMinutes }`
- `BundleHint`: `{ stop: RouteStop, sameDay, driveMinutes, tier: "same_city"|"near"|"in_area", workingDaysApart, suggestedStart?, suggestedMachineId? }` (the suggested fields are set for other-day hints)
- `RankedSlot`: `PlacementResult` plus `{ cost (lower is better), reason: "same_trip"|"on_the_way"|"earliest"|"free_day"|"next_free", bundles: BundleHint[] }`

### `GET /api/booking/settlements?q=`: job-site type-ahead

`q` (max 60 chars): 4 digits = postcode match, otherwise name prefix (case-insensitive, min 2 chars; shorter returns an empty list). Max 15 results.
-> 200 `{ settlements: Settlement[] }`

### `GET /api/booking/machines`: bookable machines

-> 200 `{ machines: Machine[] }` (tenant equipment that is bookable and has a base, by id)

### `GET /api/booking/leads/{id}/site`: booking form prefill

-> 200 `LeadSite` = `{ settlement: Settlement|null, address: string|null, source: "company_address_assumed"|"stated"|null }`. `stated` = the postcode the lead gave; `company_address_assumed` = the company's site or registered address (the UI must confirm it); all null = nothing matched. 400 invalid id, 404 lead not in the tenant.

### `POST /api/booking/slots`: ranked, feasible slots

Request:
- `settlementId` (int > 0 or null, required), `kind?` (`multi_unit_demo`|`single_machine_demo`|`job`|`private`|null), `minutes?` (int 15..600, default from kind), `machineId?` (only this machine, else any), `excludeTaskId?` (moving a booking), `siteSource?` (`stated`|`permit`|`tender`|`premises`|`company_address_assumed`; the last adds `site_assumed` to every result)
- `wanted?` (ISO date or instant), `urgent?` (boolean), `days?` (1..60, default 21), `count?` (1..20, default 3)

-> 200 `SlotsResult` = `{ site: Settlement|null, kind, minutes, from, machines: Machine[], slots: RankedSlot[] }`. Only physically possible slots are returned. 400 unknown settlement or machine, 409 no bookable machine configured.

### `POST /api/booking/check`: a hand-picked time

Request: the same fields as `slots` (without `wanted`, `urgent`, `days`, `count`) plus `startsAt` (ISO, required).

-> 200 `CheckResult` = `{ site, kind, minutes, startsAt, feasible (some machine can take it), bestMachineId|null (feasible machine adding the least driving), machines: (PlacementResult & { machineName })[], bundles: BundleHint[], alternatives: RankedSlot[] }`. `alternatives` is filled (up to 3, all feasible) only when `feasible` is false. 400 / 409 as for `slots`.

### `POST /api/booking/bookings`: create a booking

Request:
- `leadId` (int > 0), `settlementId` (int > 0), `siteSource` (as above), `startsAt` (ISO), `kind` (required, as above)
- `siteAddress?` (max 500), `minutes?` (15..600), `machineId?` (default: the check's best machine), `demoWith?` (`aron`|`peter`, sets the assignee), `overrideReason?` (5..500 chars), `replaceTaskId?` (an open visit of the same lead, ahead or missed: cancelled in the same transaction, and it does not block the new time; 409 when it is no longer open), `keepTaskIds?` (the lead's other open visits of the same sort, site visit or demo, that stay; one still ahead that is named neither here nor in `replaceTaskId` is a 409), `event?` (`demo_booked`|`call_meeting_booked`: the stage step the booking is, from the stage table; the booking and the step are written together, or neither with a 409)

The route check runs again on the write. -> 201 `{ success: true, taskId, machineId, overridden, check: CheckResult }`; `overridden` is true when the machine could not make the time and `overrideReason` was given (stored on the task, otherwise null).

Errors, all `{ error }`:
- 400 invalid body, unknown settlement or machine
- 404 lead not in the tenant
- 409 lead not open; `demoWith` host not configured; no bookable machine
- 409 time not feasible and no `overrideReason`: `{ error, check: CheckResult }` (factors plus `alternatives`), nothing is written
