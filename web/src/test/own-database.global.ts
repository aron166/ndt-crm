import { Client } from "pg";

/** Names this run's database copies (own-database.ts) and drops them once every worker is done. */
export default function setup() {
  const prefix = (process.env.IT_DATABASE_PREFIX = `it_${process.pid}_`);
  return async () => {
    const source = process.env.CONTENT_IT_DATABASE_URL ?? process.env.CAMPAIGNS_IT_DATABASE_URL ?? process.env.TENANT_SETTINGS_IT_DATABASE_URL;
    if (!source || !["localhost", "127.0.0.1"].includes(new URL(source).hostname)) return;
    const admin = new URL(source);
    admin.pathname = "/postgres";
    const client = new Client({ connectionString: admin.href });
    await client.connect();
    try {
      const { rows } = await client.query<{ datname: string }>("SELECT datname FROM pg_database WHERE starts_with(datname, $1)", [prefix]);
      for (const { datname } of rows) await client.query(`DROP DATABASE "${datname}" WITH (FORCE)`);
    } finally {
      await client.end();
    }
  };
}
