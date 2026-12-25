"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { expleeClient, getExpleeCreds } from "@/lib/integrations/explee";
import { syncExplee } from "@/lib/leads/explee-sync";
import { reportError } from "@/lib/report-error";

const TENANT_ID = 1;

// PROPOSAL copy (all Hungarian strings in this file)

async function isAdmin(userId: number): Promise<boolean> {
  const me = await db.user.findFirst({ where: { id: userId, tenantId: TENANT_ID }, select: { role: true } });
  return me?.role === "admin";
}

/** Teszt: one read (campaign list) with the stored key. */
export async function testExpleeConnection() {
  const { userId } = await getActor(TENANT_ID);
  if (userId == null) return { error: NOT_A_CRM_USER };
  if (!(await isAdmin(userId))) return { error: "Csak admin használhatja." };
  const creds = await getExpleeCreds(TENANT_ID);
  if (!creds) return { error: "Nincs mentett Explee API kulcs vagy projekt azonosító." };
  try {
    const r = await expleeClient(creds.apiKey).get<{ campaigns: unknown[] }>("/autogtm/campaigns", { project_id: creds.projectId });
    return { success: true as const, text: `Kapcsolat rendben: ${r.campaigns?.length ?? 0} kampány a projektben.` };
  } catch (err) {
    reportError("explee.test", err);
    return { error: "Az Explee nem fogadta el a kérést: ellenőrizd a kulcsot és a projekt azonosítót." };
  }
}

/** Explee szinkron button. Admin only: it writes leads for the whole tenant. */
export async function runExpleeSync() {
  const { userId } = await getActor(TENANT_ID);
  if (userId == null) return { error: NOT_A_CRM_USER };
  if (!(await isAdmin(userId))) return { error: "Csak admin indíthatja a szinkront." };
  try {
    const r = await syncExplee(TENANT_ID, fetch, true);
    if ("error" in r) return { error: r.error };
    revalidatePath("/leads");
    return {
      success: true as const,
      text: `${r.created} új, ${r.updated} frissítve` + (r.errors ? `, ${r.errors} hiba (a következő futás újrapróbálja)` : "")
        + (r.left ? `, ${r.left} még hátravan (a következő futás folytatja)` : ""),
    };
  } catch (err) {
    reportError("explee.sync", err);
    return { error: "A szinkron nem sikerült, próbáld újra később." };
  }
}
