"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { sendEmail, sendTestEmail } from "@/lib/integrations/resend";
import { requireCrmUser, requirePermission } from "@/lib/actor";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

export async function sendResendTest() {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { error: denied };

  try {
    const result = await sendTestEmail(tenantId);
    if (!result.ok) return { error: en(result.error) };
    return { success: true };
  } catch {
    return { error: "Could not send the test email." };
  }
}

export async function sendCrmEmail(input: {
  to: string;
  subject: string;
  text: string;
  companyId?: number | null;
  personId?: number | null;
}) {
  const tenantId = await currentTenantId();
  const denied = await requireCrmUser(tenantId);
  if (denied) return { error: denied };

  if (!input.to?.trim()) return { error: "Recipient missing." };
  if (!input.subject?.trim()) return { error: "Subject missing." };
  if (!input.text?.trim()) return { error: "The message cannot be empty." };
  // sendEmail writes these ids onto the interaction, so they must be ours.
  if (input.companyId != null && !(await db.company.findFirst({ where: { id: input.companyId, tenantId }, select: { id: true } }))) {
    return { error: "Company not found" };
  }
  if (input.personId != null && !(await db.person.findFirst({ where: { id: input.personId, tenantId }, select: { id: true } }))) {
    return { error: "Person not found" };
  }

  let result;
  try {
    result = await sendEmail({
      tenantId,
      to: input.to,
      subject: input.subject,
      text: input.text,
      companyId: input.companyId ?? null,
      personId: input.personId ?? null,
    });
  } catch {
    return { error: "Could not send the email." };
  }

  if (!result.ok) return { error: en(result.error) };

  if (input.companyId) revalidatePath(`/companies/${input.companyId}`);
  if (input.personId) revalidatePath(`/persons/${input.personId}`);
  return { success: true };
}
