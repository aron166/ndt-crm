// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { robotoFile } from "@/test/roboto";

/**
 * An offer mail against a slow or unsure mail server, with the real PDF and the real request. The server here keeps a key for
 * 24 hours and answers 409 when the same key comes with another body, as Resend documents it. Nothing leaves this process.
 * It has its own tenant. Skipped unless CONTENT_IT_DATABASE_URL is local.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Ajánlat küldés";
const HOUR = 3_600_000;

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer

type Answer = "ok" | "late" | "refused" | "busy";
const server = {
  answers: [] as Answer[], requests: [] as { key: string; body: string }[], kept: new Map<string, { body: string; at: number }>(), delivered: [] as string[],
  handle(key: string, body: string): Response {
    const answer = this.answers.shift() ?? "ok";
    this.requests.push({ key, body });
    if (answer === "refused") return Response.json({ name: "validation_error", message: "Invalid `to` field" }, { status: 422 });
    if (answer === "busy") return Response.json({ name: "concurrent_idempotent_requests", message: "Same idempotency key used while original request is still in progress." }, { status: 409 });
    const old = this.kept.get(key);
    const known = old && Date.now() - old.at < 24 * HOUR ? old : null;
    if (known && known.body !== body) return Response.json({ name: "invalid_idempotent_request", message: "Same idempotency key used with a different request payload." }, { status: 409 });
    if (!known) { this.kept.set(key, { body, at: Date.now() }); this.delivered.push(JSON.parse(body).to[0]); }
    if (answer === "late") throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    return Response.json({ id: "mail-1" });
  },
};
const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url) === "https://api.resend.com/emails") return server.handle(new Headers(init?.headers).get("Idempotency-Key") ?? "", String(init?.body));
  if (String(url).includes("/roboto@")) return new Response(await robotoFile(String(url), realFetch) as BodyInit);
  throw new Error("network call in a test");
});

describe.skipIf(!enabled)("sending an offer by mail (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let service: typeof import("@/lib/offers/service");
  let tenantId: number, userId: number, personId: number, leadId: number, quoteId: number;

  async function clean() {
    const mine = { tenant: { name: MARK } };
    await db.quoteLineItem.deleteMany({ where: { quote: mine } });
    await db.quote.deleteMany({ where: mine });
    await db.task.deleteMany({ where: mine });
    await db.interaction.deleteMany({ where: mine });
    await db.leadStatusHistory.deleteMany({ where: { lead: mine } });
    await db.lead.deleteMany({ where: mine });
    await db.contact.deleteMany({ where: mine });
    await db.person.deleteMany({ where: mine });
    await db.company.deleteMany({ where: mine });
    await db.integrationCredential.deleteMany({ where: mine });
    await db.auditLog.deleteMany({ where: mine });
    await db.user.deleteMany({ where: mine });
    await db.tenant.deleteMany({ where: { name: MARK } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    service = await import("@/lib/offers/service");
  });
  beforeEach(async () => {
    await clean();
    Object.assign(server, { answers: [], requests: [], kept: new Map(), delivered: [] });
    const issuer = { legalName: "Minta Kft.", brand: "Minta", address: "Győr", taxNumber: "1", companyRegNo: "1" };
    tenantId = (await db.tenant.create({ data: { name: MARK, slug: "it-ajanlat-kuldes", settings: { offers: { issuer } } } })).id;
    userId = (await db.user.create({ data: { tenantId, name: MARK, email: "it-ajanlat-kuldes@example.test", passwordHash: "x" } })).id;
    await db.integrationCredential.create({ data: { tenantId, integrationSlug: "resend", isActive: true, credentials: { apiKey: "test", fromEmail: "crm@example.test", fromName: "Minta" } } });
    const companyId = (await db.company.create({ data: { tenantId, name: `${MARK} Kft.` } })).id;
    personId = (await db.person.create({ data: { tenantId, firstName: "Anna", lastName: "Teszt", email: "anna@example.test" } })).id;
    const contactId = (await db.contact.create({ data: { tenantId, companyId, personId, email: "anna@example.test" } })).id;
    leadId = (await db.lead.create({ data: { tenantId, companyId, contactId, assignedToId: userId, status: "qualified", statusEnteredAt: new Date(), nextAction: "Ajánlat", nextDue: new Date() } })).id;
    const made = await service.createLeadOffer(leadId, { template: "demo" }, ctx());
    if (!("quoteId" in made)) throw new Error(JSON.stringify(made));
    quoteId = made.quoteId;
  });
  afterAll(async () => { vi.unstubAllGlobals(); if (db) { await clean(); await db.$disconnect(); } });

  const ctx = () => ({ tenantId, userId, actor: "user" as const });
  const send = (again?: boolean) => service.sendLeadOffer(quoteId, ctx(), again ? { again } : undefined);
  const quote = () => db.quote.findUniqueOrThrow({ where: { id: quoteId } });
  /** The first try was this long ago, for us and for the mail server. */
  async function passed(ms: number) {
    await db.$executeRaw`UPDATE audit_log SET occurred_at = occurred_at - ${ms / 1000} * interval '1 second' WHERE tenant_id = ${tenantId}`;
    await db.$executeRaw`UPDATE quotes SET updated_at = updated_at - ${ms / 1000} * interval '1 second' WHERE id = ${quoteId}`;
    for (const k of server.kept.values()) k.at -= ms;
  }

  it("a late answer and a second tap: one mail, the same request to the byte, and the offer counts as sent", async () => {
    server.answers = ["late"];
    expect(await send()).toHaveProperty("error");
    expect(await quote()).toMatchObject({ status: "draft", sentAt: null });
    expect(await send()).toMatchObject({ success: true });
    expect(server.requests).toHaveLength(2);
    expect(server.requests[1].key).toBe(server.requests[0].key);
    expect(server.requests[1].body === server.requests[0].body).toBe(true);
    expect(server.delivered).toEqual(["anna@example.test"]);
    expect(await quote()).toMatchObject({ status: "sent" });
    expect(await db.lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ status: "offer_sent" });
  });

  it("an offer that was mailed, or may have been, is never undone or deleted as if the customer had nothing", async () => {
    server.answers = ["late"];
    await send();
    expect(await quote()).toMatchObject({ status: "draft" });
    expect(await service.deleteDraftOffer(quoteId, ctx())).toHaveProperty("error");
    await service.markLeadOfferSent(quoteId, ctx());
    expect(await service.takeBackOffer(quoteId, "not_sent", ctx())).toHaveProperty("error");
    // A mail from before the tries were written down left only this row.
    await db.auditLog.deleteMany({ where: { tenantId } });
    await db.auditLog.create({ data: { tenantId, entityType: "quote", entityId: quoteId, action: "update", changes: { before: { status: "draft" }, after: { status: "sent", to: "anna@example.test" } } } });
    expect(await service.takeBackOffer(quoteId, "not_sent", ctx())).toHaveProperty("error");
    expect(await quote()).toMatchObject({ status: "sent" });
    expect(await service.takeBackOffer(quoteId, "refused", ctx())).toEqual({ success: true });
  });

  it("a mail that was refused for sure leaves a draft that can be deleted", async () => {
    server.answers = ["refused"];
    await send();
    expect(await service.deleteDraftOffer(quoteId, ctx())).toEqual({ success: true });
  });

  it("a day later the mail server has forgotten the key: the person is asked before anything is sent again", async () => {
    server.answers = ["late"];
    await send();
    await passed(25 * HOUR);
    expect(await send()).toMatchObject({ error: expect.any(String), unsure: expect.any(String) });
    expect(server.requests).toHaveLength(1);
    expect(await quote()).toMatchObject({ status: "draft" });
    expect(await send(true)).toMatchObject({ success: true });
    expect(server.requests).toHaveLength(2);
  });

  it("the same question when the process died while sending", async () => {
    await send();
    await db.quote.update({ where: { id: quoteId }, data: { status: "sending", sentAt: null } });
    await passed(25 * HOUR);
    expect(await send()).toHaveProperty("unsure");
    expect(server.delivered).toHaveLength(1);
  });

  it("the same question when the offer's own data changed after an unsure try, since that is a new mail", async () => {
    server.answers = ["late"];
    await send();
    await db.person.update({ where: { id: personId }, data: { phone: "+36300000001" } });
    expect(await send()).toHaveProperty("unsure");
    expect(server.delivered).toHaveLength(1);
  });

  it("a mail the server refused for sure asks nothing", async () => {
    server.answers = ["refused"];
    expect(await send()).toHaveProperty("error");
    await passed(25 * HOUR);
    expect(await send()).toMatchObject({ success: true });
    expect(server.delivered).toHaveLength(1);
  });

  it("when the server has this offer already, it says so and what to do", async () => {
    server.answers = ["late"];
    await send();
    // Something outside the offer changed the request, such as the sender's name.
    await db.integrationCredential.updateMany({ where: { tenantId }, data: { credentials: { apiKey: "test", fromEmail: "crm@example.test", fromName: "Más" } } });
    const r = await send();
    expect(r).toMatchObject({ error: expect.stringContaining("I sent it") });
    expect(server.delivered).toHaveLength(1);
    server.answers = ["busy"];
    expect(await send()).toMatchObject({ error: expect.stringContaining("in progress") });
    expect(await service.markLeadOfferSent(quoteId, ctx())).toEqual({ success: true });
    expect(await quote()).toMatchObject({ status: "sent" });
  });

  it("a wanted resend of a sent offer goes out as a new mail", async () => {
    await send();
    expect(await send(true)).toMatchObject({ success: true });
    expect(server.delivered).toHaveLength(2);
  });

  it("the page never learned that it went out: a second tap asks and sends nothing", async () => {
    await send();
    const before = await quote();
    expect(await send()).toMatchObject({ error: expect.any(String), unsure: expect.any(String) });
    expect(server.requests).toHaveLength(1);
    expect(await quote()).toMatchObject({ status: "sent", sentAt: before.sentAt });
  });

  it("the same question when it was handed over by hand meanwhile", async () => {
    expect(await service.markLeadOfferSent(quoteId, ctx())).toEqual({ success: true });
    expect(await send()).toHaveProperty("unsure");
    expect(server.requests).toHaveLength(0);
  });

  it("a wanted resend whose answer is lost asks again before a third mail", async () => {
    await send();
    server.answers = ["late"];
    expect(await send(true)).toHaveProperty("error");
    expect(await send()).toHaveProperty("unsure");
    expect(server.delivered).toHaveLength(2);
  });
});
