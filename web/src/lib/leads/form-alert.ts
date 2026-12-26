import "server-only";
import { familyFirst } from "@/lib/utils";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { getResendConfig, sendEmail } from "@/lib/integrations/resend";
import { demoHostsFromSettings } from "@/lib/booking/queries";
import { worksInTenant } from "@/lib/access/membership";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// raw60: every new web-form lead emails SALES (Péter + Áron, the tenant's
// demoHosts users) with the answers. INTERNAL ONLY: recipients are CRM users,
// never the lead. A no-op without Resend credentials. Never throws.

const BASE = process.env.APP_BASE_URL ?? "https://ndt-crm.vercel.app";

/** Pure: the alert text. */
export function formAlertText(lead: {
  id: number; company: string | null; contactName: string | null; email: string | null; phone: string | null;
  intent: string | null; callWindow: string | null; message: string | null; answers: Record<string, unknown>; tier: string | null;
}, base = BASE): { subject: string; text: string } {
  const answers = Object.entries(lead.answers).filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `- ${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  return {
    subject: `Új űrlapos lead: ${lead.contactName ?? lead.company ?? `#${lead.id}`}${lead.tier ? ` (${lead.tier})` : ""}`,
    text: [
      `Új lead érkezett az űrlapról (#${lead.id}).`,
      "",
      `Név: ${lead.contactName ?? "-"}`,
      `Cég: ${lead.company ?? "-"}`,
      `Telefon: ${lead.phone ?? "-"}`,
      `E-mail: ${lead.email ?? "-"}`,
      `Szándék: ${lead.intent ?? "-"}`,
      `Hívható: ${lead.callWindow ?? "-"}`,
      "",
      "Válaszok:",
      ...(answers.length ? answers : ["- (nincs)"]),
      ...(lead.message ? ["", "Üzenet:", lead.message] : []),
      "",
      `Megnyitás: ${base}/leads/${lead.id}`,
    ].join("\n"),
  };
}

type AlertResult = { userId: number; ok: true; resendId: string } | { userId: number; ok: false; error: string };

/** One app_events row per alert attempt ("form_alert_sent"); a failed trace never breaks the intake. */
async function recordAlert(tenantId: number, leadId: number, results: AlertResult[]): Promise<void> {
  try {
    await db.appEvent.create({
      data: {
        tenantId, sourceApp: "ndt-crm", eventType: "form_alert_sent",
        payload: { leadId, sent: results.filter((r) => r.ok).length, recipients: results.length, results },
      },
    });
  } catch (err) {
    reportError("leads.formAlert.trace", err, { leadId });
  }
}

export async function sendFormAlert(tenantId: number, leadId: number): Promise<{ sent: number }> {
  try {
    if (!(await getResendConfig(tenantId))) return { sent: 0 };
    const [tenant, lead] = await Promise.all([
      db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }),
      db.lead.findFirst({
        where: { id: leadId, tenantId },
        select: {
          id: true, intent: true, message: true, qualification: true, customFields: true, tier: true,
          company: { select: { name: true } },
          people: MAIN_PERSON, contact: { select: { email: true, phone: true, person: { select: { firstName: true, lastName: true } } } },
        },
      }).then(withMain),
    ]);
    if (!lead) return { sent: 0 };
    const hostIds = Object.values(demoHostsFromSettings(tenant?.settings)).filter((x): x is number => typeof x === "number");
    const users = hostIds.length
      ? await db.user.findMany({ where: { ...worksInTenant(tenantId), id: { in: hostIds } }, select: { id: true, email: true } })
      : [];
    const cf = (lead.customFields ?? {}) as Record<string, unknown>;
    const q = (lead.qualification ?? {}) as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const p = lead.contact?.person;
    const { subject, text } = formAlertText({
      id: lead.id, company: lead.company?.name ?? null,
      contactName: s(cf.contact_name) ?? familyFirst(p),
      email: s(cf.contact_email) ?? lead.contact?.email ?? null,
      phone: s(cf.contact_phone) ?? lead.contact?.phone ?? null,
      intent: lead.intent ?? s(q.intent) ?? s(q.gate),
      callWindow: s(q.call_window) ?? s(cf.call_window),
      message: lead.message, answers: q, tier: lead.tier,
    });
    if (!users.length) reportError("leads.formAlert.noRecipients", new Error("no demoHosts users"), { leadId });
    const results = await Promise.all(users.map((u) => sendEmail({ tenantId, to: u.email, subject, text, skipLog: true })));
    let sent = 0;
    for (const r of results) {
      if (r.ok) sent++; else reportError("leads.formAlert.send", new Error(r.error), { leadId });
    }
    // Delivery trace (Kai 2026-11-09): verifiable from the DB. Recipients by user id,
    // never the address; the Resend message id on success, the error otherwise.
    await recordAlert(tenantId, leadId, users.map((u, i) => {
      const r = results[i];
      return r.ok ? { userId: u.id, ok: true, resendId: r.id } : { userId: u.id, ok: false, error: r.error };
    }));
    return { sent };
  } catch (err) {
    reportError("leads.formAlert", err, { leadId });
    return { sent: 0 };
  }
}
