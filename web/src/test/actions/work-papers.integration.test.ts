// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The signed paper on a job. The storage is a stand-in, the database is real. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Papír";

const { getActor, tenant, files } = vi.hoisted(() => ({ getActor: vi.fn(), tenant: { id: 1 }, files: new Map<string, { size: number; mimeType: string }>() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/access/current", async (orig) => ({ ...(await orig<object>()), currentTenantId: async () => tenant.id }));
vi.mock("@/lib/actor", async (orig) => ({
  ...(await orig<object>()),
  userLeadCtx: async (tenantId: number) => { const { userId } = await getActor(); return userId == null ? { error: "NOT_A_CRM_USER" } : { tenantId, userId, actor: "user" as const }; },
}));
vi.mock("@/lib/content/storage", async (orig) => ({
  ...(await orig<object>()),
  createUploadUrl: async (path: string) => ({ signedUrl: `https://files.test/${path}`, token: "t" }),
  statObject: async (path: string) => files.get(path) ?? null,
  signedViewUrls: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://files.test/${p}`])),
}));

describe.skipIf(!enabled)("the signed paper on a job (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let papers: typeof import("@/app/actions/work-papers");
  let open: (typeof import("@/app/(app)/work/[id]/papers/[paperId]/route"))["GET"];
  let userId: number, workId: number;
  const pdf = { name: "Megrendelő aláírva.pdf", type: "application/pdf", size: 1000 };

  async function clean() {
    await db.workEvent.deleteMany({ where: { work: { title: MARK } } });
    await db.work.deleteMany({ where: { title: MARK } });
    await db.lead.deleteMany({ where: { subject: MARK } });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: "it-papir@example.test" } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    papers = await import("@/app/actions/work-papers");
    ({ GET: open } = await import("@/app/(app)/work/[id]/papers/[paperId]/route"));
  });
  beforeEach(async () => {
    await clean();
    files.clear(); tenant.id = 1;
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: "it-papir@example.test", passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId });
    const companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
    const leadId = (await db.lead.create({ data: { tenantId: 1, companyId, subject: MARK, status: "ordered", outcome: "won" } })).id;
    workId = (await db.work.create({ data: { tenantId: 1, leadId, companyId, title: MARK, kind: "service", acceptedAt: new Date(), acceptedVia: "before", nextDue: new Date() } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  const rows = () => db.workEvent.findMany({ where: { workId, event: "paper" } });
  const send = async () => {
    const to = await papers.requestPaperUpload(workId, pdf);
    if ("error" in to) throw new Error(to.error);
    files.set(to.path, { size: pdf.size, mimeType: pdf.type });
    return to.path;
  };

  it("is kept once with who and when, and opens from the job", async () => {
    const path = await send();
    expect(await papers.savePaper(workId, path)).toEqual({ success: true });
    expect(await papers.savePaper(workId, path)).toEqual({ success: true });
    const [row, ...more] = await rows();
    expect(more).toEqual([]);
    expect(row).toMatchObject({ actorUserId: userId, note: path });
    const res = await open(new Request("http://x"), { params: Promise.resolve({ id: String(workId), paperId: String(row.id) }) });
    expect([res.status, res.headers.get("location")]).toEqual([302, `https://files.test/${path}`]);
  });

  it("a name with two dots in a row can be saved like any other", async () => {
    const dots = await papers.requestPaperUpload(workId, { ...pdf, name: "Kiss Kft..pdf" }) as { path: string };
    files.set(dots.path, { size: 1000, mimeType: "application/pdf" });
    expect(await papers.savePaper(workId, dots.path)).toEqual({ success: true });
  });

  it("counts only when the file is really there, and is what it says", async () => {
    const path = await send();
    files.set(path, { size: 10, mimeType: "text/html" });
    expect(await papers.savePaper(workId, path)).toHaveProperty("error");
    files.delete(path);
    expect(await papers.savePaper(workId, path)).toHaveProperty("error");
    expect(await papers.requestPaperUpload(workId, { ...pdf, type: "application/zip" })).toHaveProperty("error");
    expect(await rows()).toEqual([]);
  });

  it("another business neither adds to this job nor opens its paper", async () => {
    const path = await send();
    await papers.savePaper(workId, path);
    const [row] = await rows();
    tenant.id = 2;
    expect(await papers.requestPaperUpload(workId, pdf)).toEqual({ error: "Job not found" });
    expect(await papers.savePaper(workId, path)).toEqual({ error: "Job not found" });
    expect((await open(new Request("http://x"), { params: Promise.resolve({ id: String(workId), paperId: String(row.id) }) })).status).toBe(404);
    tenant.id = 1;
    expect(await papers.savePaper(workId, path.replace(`works/${workId}/`, `works/${workId + 1}/`))).toHaveProperty("error");
  });
});
