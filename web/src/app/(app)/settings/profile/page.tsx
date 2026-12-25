// Sender profile: the name and phone the e-mail preview and the campaign launch check read.
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getActor } from "@/lib/actor";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { SenderProfileForm } from "./SenderProfileForm";
import { currentTenantId } from "@/lib/access/current";

export const metadata = { title: "Sender profile: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function SenderProfilePage() {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) notFound();
  const me = await db.user.findFirst({ where: { id: userId }, select: { name: true, settings: true } });
  if (!me) notFound();
  const phone = (me.settings as Record<string, unknown> | null)?.phone;
  return (
    <div className={`mount ${s.stack}`}>
      <PageHeader
        title="Sender profile"
        help="The sender name and phone used in campaign emails. Pick the sender on the campaign's Launch tab."
      />
      <section className={k.card}>
        <SenderProfileForm name={me.name} phone={typeof phone === "string" ? phone : ""} />
      </section>
    </div>
  );
}
