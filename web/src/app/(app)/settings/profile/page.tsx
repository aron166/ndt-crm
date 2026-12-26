// Sender profile: the name and phone the e-mail preview and the campaign launch check read, and the
// reply-to and unsubscribe footer of the business that every campaign e-mail carries.
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { SenderProfileForm } from "./SenderProfileForm";
import { CampaignEmailForm } from "./CampaignEmailForm";
import { SettingsGate } from "@/components/access/Access";
import { currentTenantId } from "@/lib/access/current";

export const metadata = { title: "Sender profile: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function SenderProfilePage() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) notFound();
  const [me, tenant] = await Promise.all([
    db.user.findFirst({ where: { id: userId }, select: { name: true, settings: true } }),
    db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }),
  ]);
  if (!me) notFound();
  const phone = (me.settings as Record<string, unknown> | null)?.phone;
  const ts = (tenant?.settings ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return (
    <>
      <PageHeader at="/settings/profile" />
      <Sheet pad>
      <div className={s.stack}>
      <p className={k.muted}>The sender name and phone used in campaign emails. Pick the sender on the campaign's Launch tab.</p>
      <section className={k.card}>
        <SenderProfileForm name={me.name} phone={text(phone)} />
      </section>
      <section className={k.card}>
        <h2 className={k.h2}>Campaign emails</h2>
        <SettingsGate><CampaignEmailForm replyTo={text(ts.outreachReplyTo)} footer={text(ts.outreachFooter)} /></SettingsGate>
      </section>
      </div>
      </Sheet>
    </>
  );
}
