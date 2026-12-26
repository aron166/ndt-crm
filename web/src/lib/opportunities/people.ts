import type { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { asActor } from "@/lib/leads/actor-stamp";
import { familyFirst, fullName } from "@/lib/utils";
import { canBeMain, cleanRoles, PERSON_ROLE_LABEL, type PersonRole } from "./roles";

// The people on the customer's side of one opportunity. One of them is the main contact: the opportunity is theirs at the
// customer. leads.contact_id (a person AT a company) is what the older screens read; a database trigger makes that person the
// main contact, and setMain() writes both. A private person has no company, so only this table names them.

interface Ctx { tenantId: number; userId: number | null }
type Result = { success: true } | { error: string };

const PERSON = { id: true, firstName: true, lastName: true, email: true, phone: true } as const;
const nameOf = (p: { firstName: string; lastName: string; email?: string | null }) => familyFirst(p) ? fullName(p.firstName, p.lastName) : p.email || "No name";

export interface PersonOn { personId: number; name: string; title: string | null; phone: string | null; email: string | null; roles: PersonRole[]; isMain: boolean }

/** Everyone on one opportunity, the main contact first. */
export async function peopleOn(tenantId: number, leadId: number): Promise<PersonOn[]> {
  const lead = await db.lead.findFirst({ where: { id: leadId, tenantId }, select: { companyId: true } });
  if (!lead) return [];
  const rows = await db.opportunityPerson.findMany({
    where: { tenantId, leadId },
    orderBy: [{ isMain: "desc" }, { id: "asc" }],
    select: {
      roles: true, isMain: true,
      person: { select: { ...PERSON, contacts: { where: { endedAt: null, companyId: lead.companyId ?? -1 }, take: 1, select: { role: true, phone: true, email: true } } } },
    },
  });
  return rows.map(({ roles, isMain, person: p }) => ({
    personId: p.id, name: nameOf(p), title: p.contacts[0]?.role ?? null,
    phone: p.contacts[0]?.phone ?? p.phone, email: p.contacts[0]?.email ?? p.email, roles: cleanRoles(roles), isMain,
  }));
}

/** The people of the company who are not on it yet: the quick picks. */
export async function colleagues(tenantId: number, companyId: number | null, leadId: number): Promise<{ id: number; name: string; title: string | null }[]> {
  if (companyId == null) return [];
  const rows = await db.contact.findMany({
    where: { tenantId, companyId, endedAt: null, person: { deletedAt: null, opportunities: { none: { leadId } } } },
    orderBy: { id: "asc" }, take: 20, select: { role: true, person: { select: PERSON } },
  });
  const seen = new Set<number>();
  return rows.filter((r) => !seen.has(r.person.id) && seen.add(r.person.id)).map((r) => ({ id: r.person.id, name: nameOf(r.person), title: r.role }));
}

const names = (roles: readonly string[]) => roles.map((r) => PERSON_ROLE_LABEL[r as PersonRole] ?? r).join(", ");
class Refused extends Error {}

/** One change to the people of one opportunity: the row is locked, so two people editing cannot leave two main contacts or none. */
async function change(ctx: Ctx, leadId: number, write: (tx: Prisma.TransactionClient, lead: { companyId: number | null }) => Promise<{ before: unknown; after: unknown } | null>): Promise<Result> {
  try {
    const done = await asActor({ userId: ctx.userId }, async (tx) => {
      const [lead] = await tx.$queryRaw<{ companyId: number | null }[]>`SELECT "company_id" AS "companyId" FROM "leads" WHERE "id" = ${leadId} AND "tenant_id" = ${ctx.tenantId} FOR UPDATE`;
      if (!lead) throw new Refused("Opportunity not found");
      return write(tx, lead);
    });
    if (done) await audit("lead", leadId, "update", { people: done.before }, { people: done.after }, { tenantId: ctx.tenantId });
    return { success: true };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

async function personHere(tx: Prisma.TransactionClient, tenantId: number, personId: number) {
  const p = await tx.person.findFirst({ where: { id: personId, tenantId, deletedAt: null }, select: { id: true, firstName: true, lastName: true } });
  if (!p) throw new Refused("Person not found");
  return nameOf(p);
}

/** Adds a person, or changes what they are in it. The first one on an opportunity with nobody else becomes the main contact. */
export async function setPersonRoles(ctx: Ctx, leadId: number, personId: number, wanted: readonly unknown[]): Promise<Result> {
  const roles = cleanRoles(wanted);
  if (roles.length === 0) return { error: "Choose what this person is in it" };
  const { tenantId } = ctx;
  return change(ctx, leadId, async (tx, lead) => {
    const name = await personHere(tx, tenantId, personId);
    const all = await tx.opportunityPerson.findMany({ where: { tenantId, leadId }, select: { personId: true, roles: true, isMain: true } });
    const now = all.find((p) => p.personId === personId);
    if (now?.isMain && !canBeMain(roles)) throw new Refused("The main contact is the one who decides or asked. Make somebody else the main contact first");
    await tx.opportunityPerson.upsert({
      where: { leadId_personId: { leadId, personId } }, update: { roles }, create: { tenantId, leadId, personId, roles },
    });
    if (!all.some((p) => p.isMain) && canBeMain(roles)) await writeMain(tx, tenantId, leadId, lead.companyId, personId);
    return { before: now ? `${name}: ${names(now.roles)}` : null, after: `${name}: ${names(roles)}` };
  });
}

/** The opportunity is theirs from now on. Somebody only on site who is made main also gets "asked": the row must say why. */
export async function setMain(ctx: Ctx, leadId: number, personId: number): Promise<Result> {
  const { tenantId } = ctx;
  return change(ctx, leadId, async (tx, lead) => {
    const name = await personHere(tx, tenantId, personId);
    const on = await tx.opportunityPerson.findFirst({ where: { tenantId, leadId, personId }, select: { isMain: true } });
    if (!on) throw new Refused("This person is not on the opportunity");
    if (on.isMain) return null;
    const old = await tx.opportunityPerson.findFirst({ where: { tenantId, leadId, isMain: true }, select: { person: { select: PERSON } } });
    await writeMain(tx, tenantId, leadId, lead.companyId, personId);
    return { before: old ? `Main contact: ${nameOf(old.person)}` : null, after: `Main contact: ${name}` };
  });
}

/** Both places that name the main contact. A person who works at the company through their contact row, anybody else here only. */
export async function writeMain(tx: Prisma.TransactionClient, tenantId: number, leadId: number, companyId: number | null, personId: number): Promise<void> {
  const contact = companyId == null ? null : await tx.contact.findFirst({ where: { tenantId, companyId, personId, endedAt: null }, orderBy: { id: "desc" }, select: { id: true } });
  const row = await tx.opportunityPerson.findUnique({ where: { leadId_personId: { leadId, personId } }, select: { roles: true } });
  const roles = canBeMain(row?.roles ?? []) ? row!.roles : [...(row?.roles ?? []), "asked"];
  await tx.opportunityPerson.updateMany({ where: { tenantId, leadId, isMain: true, personId: { not: personId } }, data: { isMain: false } });
  await tx.opportunityPerson.upsert({ where: { leadId_personId: { leadId, personId } }, update: { roles, isMain: true }, create: { tenantId, leadId, personId, roles, isMain: true } });
  await tx.lead.updateMany({ where: { id: leadId, tenantId }, data: { contactId: contact?.id ?? null } });
}

export async function removePerson(ctx: Ctx, leadId: number, personId: number): Promise<Result> {
  const { tenantId } = ctx;
  return change(ctx, leadId, async (tx) => {
    const on = await tx.opportunityPerson.findFirst({ where: { tenantId, leadId, personId }, select: { roles: true, isMain: true, person: { select: PERSON } } });
    if (!on) return null; // gone already
    if (on.isMain) throw new Refused("This is the main contact. Make somebody else the main contact first");
    await tx.opportunityPerson.deleteMany({ where: { tenantId, leadId, personId } });
    return { before: `${nameOf(on.person)}: ${names(on.roles)}`, after: null };
  });
}
