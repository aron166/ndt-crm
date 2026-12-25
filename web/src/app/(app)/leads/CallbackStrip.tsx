import Link from "next/link";
import { db } from "@/lib/db";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { notHeldContact } from "@/lib/leads/reply-check";
import { CALLBACK_TAG } from "@/lib/integrations/google-calendar";
import { budapestMidnight } from "@/lib/reports/weekly";
import { en } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";

/** Due and overdue callbacks of the signed-in user, on top of the leads page. Renders nothing when none. */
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
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="card" aria-label="Scheduled calls due" style={{ marginBlockEnd: 12 }}>
      <strong>Scheduled calls due ({rows.length})</strong>
      <ul>
        {rows.map((t) => (
          <li key={t.id}>
            <span style={{ color: t.dueDate! < at ? "var(--ui-danger-text)" : undefined }}>{fmt.format(t.dueDate!)}</span>{" "}
            {t.leadId ? <Link href={`/leads/${t.leadId}`}>{en(t.title)}</Link> : en(t.title)}
          </li>
        ))}
      </ul>
    </section>
  );
}
