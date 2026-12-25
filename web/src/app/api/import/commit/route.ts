import { NextRequest, NextResponse } from "next/server";
import { requireCrmUser } from "@/lib/actor";
import { runImport } from "@/lib/import/commit";
import type { RawRow, Mapping } from "@/lib/import/build";
import { currentTenantId } from "@/lib/access/current";

export const runtime = "nodejs";
export const maxDuration = 60;

// Single tenant today (decisions.md #12 — kept as a transport-layer literal; the
// import lib itself takes tenantId as input, so it's ctx-ready).
const MAX_ROWS = 10000;

export async function POST(req: NextRequest) {
  const tenantId = await currentTenantId();
  // A session is not enough: the proxy only proves login. Import writes tenant data.
  const denied = await requireCrmUser(tenantId);
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Érvénytelen kérés." }, { status: 400 });
  }

  const { entity, mapping, rows, dryRun, fileName } = body as {
    entity?: unknown; mapping?: unknown; rows?: unknown; dryRun?: unknown; fileName?: unknown;
  };
  const safeFileName = (typeof fileName === "string" ? fileName.trim().slice(0, 200) : "") || "ismeretlen fájl";

  if (entity !== "company" && entity !== "person") {
    return NextResponse.json({ error: "Ismeretlen entitás." }, { status: 400 });
  }
  if (!Array.isArray(rows)) {
    return NextResponse.json({ error: "Hiányzó sorok." }, { status: 400 });
  }
  if (rows.length > MAX_ROWS) {
    return NextResponse.json({ error: `Túl sok sor (max ${MAX_ROWS}).` }, { status: 413 });
  }
  if (!mapping || typeof mapping !== "object") {
    return NextResponse.json({ error: "Hiányzó oszlop-párosítás." }, { status: 400 });
  }

  // A mapping must target the entity's required field, or every row fails.
  const targets = new Set(Object.values(mapping as Record<string, string>));
  const requiredOk = entity === "company" ? targets.has("name") : (targets.has("fullName") || targets.has("lastName") || targets.has("firstName"));
  if (!requiredOk) {
    return NextResponse.json(
      { error: entity === "company" ? "A cégnév oszlopot be kell állítani." : "A név oszlopot be kell állítani." },
      { status: 400 },
    );
  }

  const result = await runImport(entity, rows as RawRow[], mapping as Mapping, {
    dryRun: Boolean(dryRun),
    tenantId,
    fileName: safeFileName,
  });
  return NextResponse.json(result);
}
