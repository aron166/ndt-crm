import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "pg";

// One login that works in two businesses, on a real database: who approves content, and whose phone goes on a letter.
const url = process.env.CAMPAIGNS_IT_DATABASE_URL;
const who = vi.hoisted(() => ({ email: "", tenant: "" }));
vi.unmock("@/lib/access/current");
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/claims", () => ({ sessionClaims: async () => ({ sub: "s", email: who.email }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: who.tenant }) }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (f: () => unknown) => { void Promise.resolve().then(f).catch(() => {}); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe.skipIf(!url)("a login in two businesses", () => {
  const c = new Client({ connectionString: url });
  const BOTH = 880001, LEFT = 880002, ADMIN = 880003, ONLY = 880004;
  let B: number;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await c.connect();
    B = (await c.query(`INSERT INTO tenants (name, slug) VALUES ('Second', 'shared-login') RETURNING id`)).rows[0].id;
    for (const [id, tenant] of [[BOTH, 1], [LEFT, B], [ADMIN, B], [ONLY, B]])
      await c.query(`INSERT INTO users (id, tenant_id, name, email, password_hash, role) VALUES ($1, $2, 'U', $3, 'x', 'member')`, [id, tenant, `u${id}@x.test`]);
    await c.query(`INSERT INTO memberships (tenant_id, user_id) VALUES ($1, $2)`, [B, BOTH]);
    await c.query(`UPDATE memberships SET status = 'disabled' WHERE user_id = $1`, [LEFT]);
    await c.query(`UPDATE memberships SET role = 'admin' WHERE user_id = $1`, [ADMIN]);
  });
  beforeEach(() => { who.email = `u${ADMIN}@x.test`; who.tenant = String(B); });
  afterAll(async () => { await (await import("@/lib/db")).db.$disconnect(); await c.end(); });

  it("a reviewer counts where they work, whichever business their login came from; someone who left does not", async () => {
    await c.query(`UPDATE tenants SET settings = $1 WHERE id = $2`, [JSON.stringify({ contentReviewers: [BOTH, LEFT] }), B]);
    const { getApprovalRule, getContentReviewers } = await import("@/lib/content/reviewers");
    expect(await getContentReviewers(B)).toEqual([BOTH]);
    expect((await getApprovalRule(B, "any")).reviewers).toEqual([BOTH]);
  });

  it("an admin sets the phone of their own people, not of someone who also works elsewhere", async () => {
    const { saveSenderPhone } = await import("@/app/actions/sender-profile");
    expect(await saveSenderPhone({ userId: ONLY, phone: "+36 30 123 4567" })).toMatchObject({ ok: true });
    expect(await saveSenderPhone({ userId: BOTH, phone: "+36 30 123 4567" })).toEqual({ error: expect.stringMatching(/another business/) });
    who.email = `u${BOTH}@x.test`;
    expect(await saveSenderPhone({ userId: BOTH, phone: "+36 30 123 4567" })).toMatchObject({ ok: true });
  });

  it("a campaign running in the other business locks the phone, without telling its name", async () => {
    await c.query(`INSERT INTO campaigns (tenant_id, name, slug, status, sender_user_id) VALUES (1, 'Quiet plan', 'quiet-plan', 'running', $1)`, [BOTH]);
    who.email = `u${BOTH}@x.test`;
    const { saveSenderPhone, saveSenderProfile } = await import("@/app/actions/sender-profile");
    for (const r of [await saveSenderPhone({ userId: BOTH, phone: "+36 30 765 4321" }), await saveSenderProfile({ name: "New Name", phone: "+36 30 765 4321" })]) {
      expect(r).toEqual({ error: expect.stringMatching(/another business/) });
      expect(JSON.stringify(r)).not.toContain("Quiet plan");
    }
  });
});
