import { randomBytes } from "node:crypto";
import { Client } from "pg";

/**
 * Every *.integration.test.ts file gets its own copy of the migrated database.
 *
 * The files run in parallel and all work as tenant 1: with one shared database, one file's open lead showed up on another
 * file's Ma page, and a settings write in one file wiped the offer issuer another file had just set (CI, 2026-12-22 and
 * 2026-12-25). Rows can be tagged per file, but "everything open in the tenant" and the settings bag cannot.
 *
 * One variable switches all of them on. Anything that is not a local Postgres is dropped, so the suites skip.
 * The source database must have no other open connection while it is copied (stop a dev server that uses it).
 */
const NAMES = ["CONTENT_IT_DATABASE_URL", "CAMPAIGNS_IT_DATABASE_URL", "TENANT_SETTINGS_IT_DATABASE_URL"];

const source = NAMES.map((n) => process.env[n]).find(Boolean);
for (const n of NAMES) delete process.env[n];

if (source && ["localhost", "127.0.0.1"].includes(new URL(source).hostname)) {
  const url = new URL(source);
  const template = decodeURIComponent(url.pathname.slice(1));
  const name = `${process.env.IT_DATABASE_PREFIX}${randomBytes(6).toString("hex")}`;
  const admin = new URL(source);
  admin.pathname = "/postgres"; // copying needs a connection to another database than the one copied
  const client = new Client({ connectionString: admin.href });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE "${name}" TEMPLATE "${template.replaceAll('"', '""')}"`);
  } finally {
    await client.end();
  }
  url.pathname = `/${name}`;
  for (const n of NAMES) process.env[n] = url.href;
  // Also where the app's own client looks: a file that loads it at the top would else work in the database that is copied, and hold it
  // open, so that the next copy fails ("is being accessed by other users", CI 2026-12-26).
  process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
}
