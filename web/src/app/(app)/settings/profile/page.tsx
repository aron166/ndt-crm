// Sender profile: the name and phone the e-mail preview and the campaign launch check read, and the
// reply-to and unsubscribe footer of the business that every campaign e-mail carries.
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { SenderProfileForm } from "./SenderProfileForm";
import { CampaignEmailForm } from "./CampaignEmailForm";
import { SettingsGate } from "@/components/access/Access";
import { currentTenantId } from "@/lib/access/current";

export const metadata = { title: "Sender" };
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
      <Sheet narrow>
        <Section title="You as a sender">
          <p className={f.hint}>The name and phone in the campaign emails you send. The sender is picked on the campaign.</p>
          <SenderProfileForm name={me.name} phone={text(phone)} />
        </Section>
        <Section title="Every campaign email">
          <SettingsGate><CampaignEmailForm replyTo={text(ts.outreachReplyTo)} footer={text(ts.outreachFooter)} /></SettingsGate>
        </Section>
      </Sheet>
    </>
  );
}
