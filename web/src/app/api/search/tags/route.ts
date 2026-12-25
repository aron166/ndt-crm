import { db } from "@/lib/db";
import { NextResponse } from "next/server";
import { currentTenantId } from "@/lib/access/current";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";

  const tags = await db.tag.findMany({
    where: {
      tenantId: await currentTenantId(),
      ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    },
    select: { id: true, name: true, color: true },
    orderBy: { name: "asc" },
    take: 20,
  });
  return NextResponse.json(tags);
}
