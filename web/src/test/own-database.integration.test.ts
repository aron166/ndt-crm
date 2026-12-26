// @vitest-environment node
import { expect, it } from "vitest";
// On purpose at the top: the client reads its address on import, before any `beforeAll` could change it.
import { db } from "@/lib/db";

it.skipIf(!process.env.CONTENT_IT_DATABASE_URL)("a client loaded at the top of a file works in the file's own copy, never in the database that is copied", async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  await db.$disconnect();
  expect(name).toMatch(/^it_\d+_[0-9a-f]{12}$/);
});
