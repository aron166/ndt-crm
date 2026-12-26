import { getEntityHistory } from "@/app/actions/audit";
import { formatDateTime } from "@/lib/utils";
import type { AuditEntityType } from "@/lib/audit";
import { en } from "@/lib/en";
import { wordOf } from "./audit-words";
import s from "./audit-log.module.css";

const ACTION_LABEL: Record<string, string> = { create: "Created", update: "Changed", delete: "Deleted" };

const FIELD_LABELS: Record<string, string> = {
  title: "Title", status: "Status", type: "Type", category: "Category",
  dueDate: "Due", estimatedMinutes: "Planned minutes",
  description: "Description", endedAt: "Closed", role: "Role",
  direction: "Direction", occurredAt: "Time",
  companyId: "Company", personId: "Person",
};

/** The fields a business added itself lie one level down, under `own`, away from ours of the same name. */
const flat = (v: Record<string, unknown> | null) => {
  if (!v || typeof v.own !== "object" || !v.own) return v;
  const { own, ...rest } = v;
  return { ...rest, ...Object.fromEntries(Object.entries(own as Record<string, unknown>).map(([k, x]) => [k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " "), x])) };
};

type AuditEntry = Awaited<ReturnType<typeof getEntityHistory>>[number];

const NONE = "nothing";
const shown = (v: unknown) => (v === null || v === undefined || v === "" ? NONE : en(String(v)));
/** The fields that say something, in one line. */
const listOf = (type: string, v: Record<string, unknown>) => Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== "").map(([k, x]) => `${FIELD_LABELS[k] ?? k}: ${wordOf(type, k, x)}`).join(", ");

/** Pure display, safe in client components: what was changed, from what to what, and when. */
export function AuditLogEntries({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <p className={s.none}>No changes recorded.</p>;
  return (
    <ul className={s.list}>
      {entries.map((e) => {
        const raw = e.changes as { before: Record<string, unknown> | null; after: Record<string, unknown> | null };
        const before = flat(raw.before), after = flat(raw.after);
        return (
          <li key={e.id}>
            <span className={s.what}>
              <strong>{ACTION_LABEL[e.action] ?? ACTION_LABEL.update}</strong>
              {e.action === "create" && after && <span>{listOf(e.entityType, after)}</span>}
              {e.action === "delete" && before && <span>{listOf(e.entityType, before)}</span>}
              {e.action === "update" && Object.keys(after ?? {}).map((k) => <span key={k}>{FIELD_LABELS[k] ?? k}: {shown(wordOf(e.entityType, k, before?.[k]))} to <b>{shown(wordOf(e.entityType, k, after?.[k]))}</b></span>)}
            </span>
            <span className={s.when}>{formatDateTime(e.occurredAt)}</span>
          </li>
        );
      })}
    </ul>
  );
}

// Server component wrapper — only use this in server components (pages, layouts)
export async function AuditLogTab({ type, id }: { type: AuditEntityType; id: number }) {
  const entries = await getEntityHistory(type, id);
  return <AuditLogEntries entries={entries} />;
}
