import { getEntityHistory } from "@/app/actions/audit";
import { formatDateTime } from "@/lib/utils";
import type { AuditEntityType } from "@/lib/audit";
import { en } from "@/lib/en";

const ACTION_LABEL: Record<string, { label: string; tone: string }> = {
  create: { label: "Created", tone: "mint" },
  update: { label: "Changed",  tone: "sky"  },
  delete: { label: "Deleted",    tone: "coral"    },
};

const FIELD_LABELS: Record<string, string> = {
  title: "Title", status: "Status", type: "Type",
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

function ChangeRow({ field, before, after }: { field: string; before: unknown; after: unknown }) {
  const label = FIELD_LABELS[field] ?? field;
  const fmt = (v: unknown) =>
    v === null || v === undefined
      ? <span className="italic" style={{ color: "var(--ui-text-muted)" }}>-</span>
      : <span style={{ fontWeight: 500 }}>{en(String(v))}</span>;
  return (
    <div className="flex items-start gap-2 text-xs" style={{ color: "var(--ui-text-muted)" }}>
      <span className="shrink-0 w-28" style={{ color: "var(--ui-text-muted)" }}>{label}</span>
      <span className="line-through" style={{ color: "var(--ui-text-muted)" }}>{fmt(before)}</span>
      <span style={{ color: "var(--ui-text-muted)" }}>→</span>
      <span style={{ color: "var(--ui-text)" }}>{fmt(after)}</span>
    </div>
  );
}

// Pure display component — accepts pre-fetched data, safe to use in client components
export function AuditLogEntries({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="text-sm py-6 text-center" style={{ color: "var(--ui-text-muted)" }}>
        No changes recorded. Future changes show here.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {entries.map((e) => {
        const actionMeta = ACTION_LABEL[e.action] ?? ACTION_LABEL.update;
        const raw = e.changes as {
          before: Record<string, unknown> | null;
          after: Record<string, unknown> | null;
        };
        const changes = { before: flat(raw.before), after: flat(raw.after) };
        const changedFields = e.action === "update" ? Object.keys(changes.after ?? {}) : [];

        return (
          <div key={e.id} className="p-4" style={{ background: "var(--ui-surface)", border: "1px solid var(--ui-border)", borderRadius: "var(--ui-radius-surface)" }}>
            <div className="flex items-center gap-2 mb-2">
              <span className={`badge-ds ${actionMeta.tone}`}>
                {actionMeta.label}
              </span>
              <span className="text-xs ml-auto" style={{ color: "var(--ui-text-muted)" }}>
                {formatDateTime(e.occurredAt)}
              </span>
            </div>

            {e.action === "create" && changes.after && (
              <p className="text-xs" style={{ color: "var(--ui-text-muted)" }}>
                {Object.entries(changes.after)
                  .filter(([, v]) => v !== null && v !== undefined && v !== "")
                  .map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`)
                  .join(" · ")}
              </p>
            )}

            {e.action === "update" && changedFields.length > 0 && (
              <div className="space-y-1">
                {changedFields.map((field) => (
                  <ChangeRow key={field} field={field}
                    before={changes.before?.[field]} after={changes.after?.[field]} />
                ))}
              </div>
            )}

            {e.action === "delete" && changes.before && (
              <p className="text-xs line-through" style={{ color: "var(--ui-text-muted)" }}>
                {Object.entries(changes.before)
                  .filter(([, v]) => v !== null && v !== undefined)
                  .map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`)
                  .join(" · ")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Server component wrapper — only use this in server components (pages, layouts)
export async function AuditLogTab({ type, id }: { type: AuditEntityType; id: number }) {
  const entries = await getEntityHistory(type, id);
  return <AuditLogEntries entries={entries} />;
}
