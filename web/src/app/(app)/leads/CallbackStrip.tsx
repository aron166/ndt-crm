import Link from "next/link";
import { db } from "@/lib/db";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { budapestMidnight } from "@/lib/reports/weekly";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";
import s from "./callback-strip.module.css";

/** Due and overdue callbacks of the signed-in user, over the board. Renders nothing when none. */
export async function CallbackStrip({ userId }: { userId: number | null }) {
  const tenantId = await currentTenantId();
  if (userId == null) return null;
  const at = new Date();
  const endOfToday = new Date(budapestMidnight(at).getTime() + 86_400_000);
  const rows = await db.task.findMany({
    where: {
      tenantId, assignedToId: userId, status: { in: ["created", "in_progress"] },
      setMembership: { has: CALLBACK_TAG }, dueDate: { lt: endOfToday },
      AND: [notHeldContact(await doNotCallIds(tenantId))],
    },
    orderBy: { dueDate: "asc" }, take: 20,
    select: { id: true, title: true, dueDate: true, leadId: true },
  });
  if (rows.length === 0) return null;
  return (
    <section className={s.calls} aria-labelledby="calls-due">
      <h2 id="calls-due" className={s.callsHead}>Agreed calls due <span>{rows.length}</span></h2>
      <ul>
        {rows.map((t) => {
          const due = dueLabel(t.dueDate!, at);
          return <li key={t.id}>{t.leadId ? <Link href={`/leads/${t.leadId}`}>{en(t.title)}</Link> : en(t.title)}<span className={due.late ? s.late : undefined}>{due.text}</span></li>;
        })}
      </ul>
    </section>
  );
}
