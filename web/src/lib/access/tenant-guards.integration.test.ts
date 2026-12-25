import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

// Real Postgres: the database itself refuses a link between two businesses (migration memberships_and_tenant_guards).
const url = process.env.CAMPAIGNS_IT_DATABASE_URL;

describe.skipIf(!url)("two businesses in one database", () => {
  const c = new Client({ connectionString: url });
  const one = async (sql: string, args: unknown[] = []) => Number((await c.query(sql, args)).rows[0].id);
  const now = "now()";
  let B: number, userA: number, userB: number, companyA: number, companyB: number, personB: number;

  beforeAll(async () => {
    await c.connect();
    B = await one(`INSERT INTO tenants (name, slug) VALUES ('Second', 'second-guard') RETURNING id`);
    const user = (t: number, e: string, role: string) => one(`INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES ($1, $2, $2, 'x', $3) RETURNING id`, [t, e, role]);
    userA = await user(1, "guard-a@x.test", " Admin ");
    userB = await user(B, "guard-b@x.test", "whatever");
    companyA = await one(`INSERT INTO companies (tenant_id, name, updated_at) VALUES (1, 'A', ${now}) RETURNING id`);
    companyB = await one(`INSERT INTO companies (tenant_id, name, updated_at) VALUES ($1, 'B', ${now}) RETURNING id`, [B]);
    personB = await one(`INSERT INTO persons (tenant_id, first_name, last_name, updated_at) VALUES ($1, 'P', 'B', ${now}) RETURNING id`, [B]);
  });
  afterAll(() => c.end());

  const lead = (t: number, col: string, id: number) => c.query(`INSERT INTO leads (tenant_id, ${col}) VALUES ($1, $2) RETURNING id`, [t, id]);

  it("a users row written the old way gets its membership, with a clean role", async () => {
    const roles = (await c.query(`SELECT user_id, tenant_id, role, status FROM memberships WHERE user_id = ANY($1) ORDER BY user_id`, [[userA, userB]])).rows;
    expect(roles).toEqual([{ user_id: userA, tenant_id: 1, role: "admin", status: "active" }, { user_id: userB, tenant_id: B, role: "member", status: "active" }]);
    await c.query(`UPDATE users SET role = 'manager' WHERE id = $1`, [userB]);
    expect((await c.query(`SELECT role FROM memberships WHERE user_id = $1`, [userB])).rows).toEqual([{ role: "manager" }]);
    await expect(c.query(`UPDATE memberships SET role = 'king' WHERE user_id = $1`, [userB])).rejects.toThrow(/memberships_role_check/);
  });

  it("a login can still be added by a writer with an empty search_path, as Supabase functions have", async () => {
    await c.query("SET search_path = ''");
    try {
      await c.query(`INSERT INTO public.users (tenant_id, name, email, password_hash) VALUES (1, 'P', 'guard-path@x.test', 'x')`);
      await c.query(`INSERT INTO public.leads (tenant_id, company_id) VALUES (1, $1)`, [companyA]);
    } finally { await c.query("RESET search_path"); }
  });

  it("nobody but the owner may call the function that attaches the guards", async () => {
    expect((await c.query(`SELECT has_function_privilege('public', 'attach_tenant_guards()', 'execute') AS may`)).rows[0].may).toBe(false);
  });

  it("a record cannot point at another business's company, person or user, on insert or later", async () => {
    await expect(lead(1, "company_id", companyB)).rejects.toThrow(/another tenant/);
    await expect(lead(1, "assigned_to_id", userB)).rejects.toThrow(/another tenant/);
    const id = Number((await lead(1, "company_id", companyA)).rows[0].id);
    await expect(c.query(`UPDATE leads SET company_id = $1 WHERE id = $2`, [companyB, id])).rejects.toThrow(/another tenant/);
    await expect(c.query(`INSERT INTO contacts (tenant_id, person_id, company_id, started_at) VALUES (1, $1, $2, ${now})`, [personB, companyA])).rejects.toThrow(/another tenant/);
    await c.query(`UPDATE leads SET company_id = NULL, assigned_to_id = $1 WHERE id = $2`, [userA, id]);
  });

  it("a job cannot sit on a stage of another business's pipeline", async () => {
    const p = await one(`INSERT INTO pipelines (tenant_id, name, updated_at) VALUES ($1, 'P', ${now}) RETURNING id`, [B]);
    const s = await one(`INSERT INTO pipeline_stages (pipeline_id, name, position) VALUES ($1, 'S', 1) RETURNING id`, [p]);
    const mine = await one(`INSERT INTO pipelines (tenant_id, name, updated_at) VALUES (1, 'Mine', ${now}) RETURNING id`);
    await expect(c.query(`INSERT INTO deals (tenant_id, company_id, pipeline_id, stage_id, title, updated_at) VALUES (1, $1, $2, $3, 'x', ${now})`, [companyA, mine, s])).rejects.toThrow(/stage_id.*another tenant/);
  });

  it("someone who works in both can be used in both, and stays on old records after leaving", async () => {
    await c.query(`INSERT INTO memberships (tenant_id, user_id) VALUES ($1, $2)`, [B, userA]);
    await lead(B, "assigned_to_id", userA);
    await c.query(`UPDATE memberships SET status = 'disabled' WHERE tenant_id = $1 AND user_id = $2`, [B, userA]);
    await c.query(`UPDATE leads SET message = 'still editable' WHERE tenant_id = $1 AND assigned_to_id = $2`, [B, userA]);
  });

  it("a record never moves to another business", async () => {
    await expect(c.query(`UPDATE companies SET tenant_id = $1 WHERE id = $2`, [B, companyA])).rejects.toThrow(/cannot move to another tenant/);
    await c.query(`UPDATE companies SET tenant_id = 1 WHERE id = $1`, [companyA]); // the same value is not a move
  });

  it("every table and foreign key has its guard (a new migration ends with attach_tenant_guards)", async () => {
    const count = async () => (await c.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'tenant_fixed' OR tgname LIKE 'tenant\\_ref\\_%'`)).rows[0].n;
    const before = await count();
    await c.query(`SELECT attach_tenant_guards()`);
    expect(before).toBeGreaterThan(130);
    expect(await count()).toBe(before);
    const bare = await c.query(`SELECT c.relname FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
      AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'tenant_fixed')`);
    expect(bare.rows).toEqual([]);
  });
});
