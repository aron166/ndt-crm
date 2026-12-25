"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Pencil, Zap, X } from "lucide-react";
import {
  createAutomation, updateAutomation, toggleAutomation, deleteAutomation,
} from "@/app/actions/automations";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import s from "./automations.module.css";
import { useBusy } from "@/lib/use-busy";

// ── Static option sets ──────────────────────────

const TRIGGERS = [
  { v: "lead_created", l: "New lead arrived" },
  { v: "lead_status_changed", l: "Lead stage changed" },
  { v: "lead_idle", l: "Lead not contacted for X days (timed)" },
  { v: "deal_stage_changed", l: "Job stage changed" },
  { v: "deal_idle_in_stage", l: "Job in one stage for X days (timed)" },
] as const;

const OPS = [
  { v: "eq", l: "equals" },
  { v: "ne", l: "does not equal" },
  { v: "gt", l: "greater than" },
  { v: "lt", l: "less than" },
  { v: "contains", l: "contains" },
  { v: "is_empty", l: "is empty" },
  { v: "is_not_empty", l: "is not empty" },
] as const;

const TASK_TYPES = [
  { v: "call", l: "Call" },
  { v: "email", l: "Email" },
  { v: "meeting", l: "Meeting" },
  { v: "document", l: "Document" },
  { v: "field_visit", l: "Field visit" },
  { v: "internal", l: "Internal" },
] as const;

const CATEGORIES = [
  { v: "revenue_generating", l: "Revenue generating" },
  { v: "non_revenue", l: "Not revenue generating" },
] as const;

const LEAD_FIELDS = [
  { key: "source", label: "Source" },
  { key: "serviceInterest", label: "Service" },
  { key: "estimatedValue", label: "Estimated value" },
  { key: "message", label: "Message" },
  { key: "sourceApp", label: "Source app" },
  { key: "status", label: "Status" },
  { key: "outcome", label: "Outcome (open/won/lost)" },
  { key: "channel", label: "Channel" },
  { key: "tier", label: "Tier (A–E)" },
  { key: "callOutcome", label: "Call outcome (key)" },
  { key: "idleDays", label: "Idle days (lead_idle)" },
  // Company attributes (auto-merged by the engine for richer targeting):
  { key: "company_warmth", label: "Company: warmth" },
  { key: "company_pipeline", label: "Company: status" },
  { key: "company_county", label: "Company: county" },
  { key: "company_city", label: "Company: town" },
  { key: "company_industry", label: "Company: industry (TEÁOR letter)" },
  { key: "company_teaor", label: "Company: TEÁOR code" },
];
const DEAL_FIELDS = [
  { key: "value", label: "Value" },
  { key: "stageId", label: "Stage (ID)" },
];

function fieldsForTrigger(t: string) {
  return t.startsWith("deal") ? DEAL_FIELDS : LEAD_FIELDS;
}

// ── Types ───────────────────────────────────────────────────────────

interface Cond { field: string; op: string; value: string }

interface RuleRow {
  id: number;
  name: string;
  isActive: boolean;
  triggerType: string;
  triggerConfig: unknown;
  conditions: unknown;
  actionType: string;
  actionConfig: unknown;
  lastRunAt: string | Date | null;
}

interface Opt { key: string; label: string }
interface StageOpt { id: number; label: string }
interface UserOpt { id: number; name: string }

interface FormState {
  name: string;
  triggerType: string;
  toStatus: string;
  toStageId: string;
  stageId: string;
  idleDays: string;
  conditions: Cond[];
  actionType: string;
  titleTemplate: string;
  taskType: string;
  category: string;
  dueInDays: string;
  dueInMinutes: string;
  descriptionTemplate: string;
  subjectTemplate: string;
  bodyTemplate: string;
  sendOnce: boolean;
  toStatus2: string;
  assignedToId: string;
  webhookUrl: string;
  leadIdleStatus: string;
}

const EMPTY: FormState = {
  name: "",
  triggerType: "lead_created",
  toStatus: "",
  toStageId: "",
  stageId: "",
  idleDays: "7",
  conditions: [],
  actionType: "create_task",
  titleTemplate: "",
  taskType: "call",
  category: "revenue_generating",
  dueInDays: "1",
  dueInMinutes: "",
  descriptionTemplate: "",
  subjectTemplate: "",
  bodyTemplate: "",
  sendOnce: true,
  toStatus2: "",
  assignedToId: "",
  webhookUrl: "",
  leadIdleStatus: "",
};

function fromRule(r: RuleRow): FormState {
  const tc = (r.triggerConfig ?? {}) as Record<string, unknown>;
  const ac = (r.actionConfig ?? {}) as Record<string, unknown>;
  const conds = Array.isArray(r.conditions)
    ? (r.conditions as Record<string, unknown>[]).map((c) => ({
        field: String(c.field ?? ""), op: String(c.op ?? "eq"),
        value: c.value == null ? "" : String(c.value),
      }))
    : [];
  return {
    name: r.name,
    triggerType: r.triggerType,
    toStatus: tc.toStatus ? String(tc.toStatus) : "",
    toStageId: tc.toStageId != null ? String(tc.toStageId) : "",
    stageId: tc.stageId != null ? String(tc.stageId) : "",
    idleDays: tc.idleDays != null ? String(tc.idleDays) : "7",
    conditions: conds,
    actionType: r.actionType || "create_task",
    titleTemplate: ac.titleTemplate ? String(ac.titleTemplate) : "",
    taskType: ac.type ? String(ac.type) : "call",
    category: ac.category ? String(ac.category) : "revenue_generating",
    dueInDays: ac.dueInDays != null ? String(ac.dueInDays) : "",
    dueInMinutes: ac.dueInMinutes != null ? String(ac.dueInMinutes) : "",
    descriptionTemplate: ac.descriptionTemplate ? String(ac.descriptionTemplate) : "",
    subjectTemplate: ac.subjectTemplate ? String(ac.subjectTemplate) : "",
    bodyTemplate: ac.bodyTemplate ? String(ac.bodyTemplate) : "",
    sendOnce: ac.sendOnce !== false,
    toStatus2: ac.toStatus ? String(ac.toStatus) : "",
    assignedToId: ac.assignedToId != null ? String(ac.assignedToId) : "",
    webhookUrl: ac.url ? String(ac.url) : "",
    leadIdleStatus: tc.status ? String(tc.status) : "",
  };
}

export function AutomationsClient({
  rules, leadStatuses, stages, users,
}: {
  rules: RuleRow[];
  leadStatuses: Opt[];
  stages: StageOpt[];
  users: UserOpt[];
}) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useBusy();

  function set<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function openCreate() {
    setForm(EMPTY); setEditingId(null); setError(null); setShowForm(true);
  }
  function openEdit(r: RuleRow) {
    setForm(fromRule(r)); setEditingId(r.id); setError(null); setShowForm(true);
  }
  function closeForm() {
    setShowForm(false); setEditingId(null); setError(null); setForm(EMPTY);
  }

  function buildTriggerConfig(): Record<string, unknown> {
    switch (form.triggerType) {
      case "lead_status_changed":
        return form.toStatus ? { toStatus: form.toStatus } : {};
      case "deal_stage_changed":
        return form.toStageId ? { toStageId: Number(form.toStageId) } : {};
      case "deal_idle_in_stage":
        return {
          ...(form.stageId ? { stageId: Number(form.stageId) } : {}),
          idleDays: Number(form.idleDays) || 0,
        };
      case "lead_idle":
        return {
          ...(form.leadIdleStatus ? { status: form.leadIdleStatus } : {}),
          idleDays: Number(form.idleDays) || 0,
        };
      default:
        return {};
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) { setError("Name is required"); return; }
    const isEmail = form.actionType === "send_email";
    const isTask = form.actionType === "create_task";
    let dueInDays: number | undefined;
    let dueInMinutes: number | undefined;
    if (isEmail) {
      if (!form.subjectTemplate.trim()) { setError("Email subject is required"); return; }
      if (!form.bodyTemplate.trim()) { setError("Email body is required"); return; }
    } else if (isTask) {
      if (!form.titleTemplate.trim()) { setError("Task title is required"); return; }
      if (form.dueInDays !== "") {
        dueInDays = Number(form.dueInDays);
        if (!Number.isFinite(dueInDays) || dueInDays < 0) { setError("Invalid due time (days)"); return; }
      }
      if (form.dueInMinutes !== "") {
        dueInMinutes = Number(form.dueInMinutes);
        if (!Number.isInteger(dueInMinutes) || dueInMinutes < 1) { setError("Invalid due time (minutes)"); return; }
      }
    }

    const data = new FormData();
    data.set("name", form.name.trim());
    data.set("triggerType", form.triggerType);
    data.set("actionType", form.actionType);
    data.set("triggerConfig", JSON.stringify(buildTriggerConfig()));
    const conds = form.conditions
      .filter((c) => c.field && c.op)
      .map((c) => ({ field: c.field, op: c.op, value: c.value }));
    data.set("conditions", JSON.stringify(conds));
    const otherAction: Record<string, unknown> =
      form.actionType === "change_lead_status" ? { toStatus: form.toStatus2 }
      : form.actionType === "assign_lead" ? { assignedToId: Number(form.assignedToId) || null }
      : form.actionType === "webhook_out" ? { url: form.webhookUrl.trim() }
      : {};
    data.set("actionConfig", JSON.stringify(isEmail
      ? {
          subjectTemplate: form.subjectTemplate.trim(),
          bodyTemplate: form.bodyTemplate.trim(),
          sendOnce: form.sendOnce,
        }
      : !isTask ? otherAction
      : {
          titleTemplate: form.titleTemplate.trim(),
          type: form.taskType || undefined,
          category: form.category || undefined,
          // Minutes win in the engine, so never save both: the form would show a day it ignores.
          dueInDays: dueInMinutes != null ? undefined : dueInDays,
          dueInMinutes,
          assignedToId: Number(form.assignedToId) || undefined,
          descriptionTemplate: form.descriptionTemplate.trim() || undefined,
        }));

    startTransition(async () => {
      const res = editingId
        ? await updateAutomation(editingId, data)
        : await createAutomation(data);
      if (res && "error" in res) { setError(res.error); return; }
      closeForm();
      router.refresh();
    });
  }

  function handleToggle(r: RuleRow) {
    startTransition(async () => {
      const res = await toggleAutomation(r.id, !r.isActive);
      if (res && "error" in res && res.error) { setError(res.error); return; }
      router.refresh();
    });
  }
  function handleDelete(id: number) {
    if (!confirm("Delete this rule?")) return;
    startTransition(async () => {
      const res = await deleteAutomation(id);
      if (res && "error" in res && res.error) { setError(res.error); return; }
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Automations"
        help="Rules: when an event happens, a task is created automatically."
        actions={showForm ? undefined : (
          <button type="button" onClick={openCreate} className={`${k.btn} ${k.btnPrimary}`}>
            <Plus style={{ width: 14, height: 14 }} /> New rule
          </button>
        )}
      />

      {error && !showForm && (
        <div className={k.card} style={{ fontSize: 14, color: "var(--ui-danger-text)" }}>{error}</div>
      )}

      {showForm && (
        <RuleForm
          form={form} set={set} stages={stages} leadStatuses={leadStatuses} users={users}
          editing={editingId != null} error={error} pending={pending}
          onSubmit={handleSubmit} onCancel={closeForm}
          addCondition={() => set("conditions", [...form.conditions, { field: fieldsForTrigger(form.triggerType)[0].key, op: "eq", value: "" }])}
          updateCondition={(i, patch) => set("conditions", form.conditions.map((c, idx) => idx === i ? { ...c, ...patch } : c))}
          removeCondition={(i) => set("conditions", form.conditions.filter((_, idx) => idx !== i))}
        />
      )}

      {/* Rule list */}
      {rules.length === 0 ? (
        <div className={`${k.card} ${k.muted}`}>
          No automation rules yet. Create one with the button above.
        </div>
      ) : (
        <div className={s.list}>
          {rules.map((r) => (
            <RuleCard
              key={r.id} rule={r} leadStatuses={leadStatuses} stages={stages}
              pending={pending} onToggle={() => handleToggle(r)}
              onEdit={() => openEdit(r)} onDelete={() => handleDelete(r.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Rule list card ──────────────────────────────────────────────────

function describeTrigger(r: RuleRow, leadStatuses: Opt[], stages: StageOpt[]): string {
  const tc = (r.triggerConfig ?? {}) as Record<string, unknown>;
  const base = TRIGGERS.find((t) => t.v === r.triggerType)?.l ?? r.triggerType;
  if (r.triggerType === "lead_status_changed" && tc.toStatus) {
    const s = leadStatuses.find((x) => x.key === tc.toStatus);
    return `${base} → ${s?.label ?? tc.toStatus}`;
  }
  if (r.triggerType === "deal_stage_changed" && tc.toStageId != null) {
    const s = stages.find((x) => x.id === Number(tc.toStageId));
    return `${base} → ${s?.label ?? tc.toStageId}`;
  }
  if (r.triggerType === "deal_idle_in_stage" || r.triggerType === "lead_idle") {
    const st = tc.status ? ` · ${leadStatuses.find((x) => x.key === tc.status)?.label ?? tc.status}` : "";
    return `${base} (${tc.idleDays ?? "?"} days)${st}`;
  }
  return base;
}

function RuleCard({
  rule, leadStatuses, stages, pending, onToggle, onEdit, onDelete,
}: {
  rule: RuleRow; leadStatuses: Opt[]; stages: StageOpt[]; pending: boolean;
  onToggle: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const ac = (rule.actionConfig ?? {}) as Record<string, unknown>;
  const actionSummary =
    rule.actionType === "send_email" ? `email: „${(ac.subjectTemplate as string | undefined) ?? "-"}”`
    : rule.actionType === "change_lead_status" ? `lead stage → ${leadStatuses.find((s) => s.key === ac.toStatus)?.label ?? ac.toStatus}`
    : rule.actionType === "assign_lead" ? `owner → #${ac.assignedToId}`
    : rule.actionType === "webhook_out" ? `webhook → ${ac.url}`
    : `task: „${(ac.titleTemplate as string | undefined) ?? "-"}”`;
  const condCount = Array.isArray(rule.conditions) ? rule.conditions.length : 0;
  return (
    <div className={k.card} style={{ opacity: rule.isActive ? 1 : 0.6 }}>
      <div className={s.ruleRow}>
        <div className={s.ruleMain}>
          <div className={s.ruleName}>
            <Zap style={{ width: 14, height: 14, color: rule.isActive ? "var(--ui-mark)" : "var(--ui-text-muted)" }} />
            <span className={s.name}>{rule.name}</span>
            {!rule.isActive && <span className={k.muted}>inactive</span>}
          </div>
          <div className={k.muted}>
            {describeTrigger(rule, leadStatuses, stages)}
            {condCount > 0 && <span> · conditions: {condCount}</span>}
            <span> → {actionSummary}</span>
          </div>
        </div>
        <div className={s.ruleActions}>
          <label className={s.toggle}>
            <input type="checkbox" data-switch checked={rule.isActive} onChange={onToggle} disabled={pending} />
            active
          </label>
          <button type="button" onClick={onEdit} disabled={pending} title="Edit" aria-label="Edit" className={`${k.btn} ${k.btnIcon}`}>
            <Pencil style={{ width: 13, height: 13 }} />
          </button>
          <button type="button" onClick={onDelete} disabled={pending} title="Delete" aria-label="Delete" className={`${k.btn} ${k.btnIcon} ${s.danger}`}>
            <Trash2 style={{ width: 13, height: 13 }} />
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Builder form ────────────────────────────────────────────────────

function RuleForm({
  form, set, stages, leadStatuses, users, editing, error, pending, onSubmit, onCancel,
  addCondition, updateCondition, removeCondition,
}: {
  form: FormState;
  set: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
  stages: StageOpt[]; leadStatuses: Opt[]; users: UserOpt[];
  editing: boolean; error: string | null; pending: boolean;
  onSubmit: (e: React.FormEvent) => void; onCancel: () => void;
  addCondition: () => void;
  updateCondition: (i: number, patch: Partial<Cond>) => void;
  removeCondition: (i: number) => void;
}) {
  const condFields = fieldsForTrigger(form.triggerType);
  return (
    <form onSubmit={onSubmit} className={s.form}>
      <h2 className={k.h2}>{editing ? "Edit rule" : "New rule"}</h2>
      <section className={k.card}>
        <div>
          <label className={s.label}>Name</label>
          <input className={s.field} value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. New lead → contact task" autoFocus />
        </div>
      </section>

      {/* Trigger */}
      <section className={k.card}>
          <h3 className={k.h2}>Trigger: when…</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={s.label}>Event</label>
              <select className={s.field} value={form.triggerType} onChange={(e) => { set("triggerType", e.target.value); set("conditions", []); }}>
                {TRIGGERS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
              </select>
            </div>

            {form.triggerType === "lead_status_changed" && (
              <div>
                <label className={s.label}>Target stage (empty = any)</label>
                <select className={s.field} value={form.toStatus} onChange={(e) => set("toStatus", e.target.value)}>
                  <option value="">Any stage</option>
                  {leadStatuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </div>
            )}

            {form.triggerType === "deal_stage_changed" && (
              <div>
                <label className={s.label}>Target stage (empty = any)</label>
                <select className={s.field} value={form.toStageId} onChange={(e) => set("toStageId", e.target.value)}>
                  <option value="">Any stage</option>
                  {stages.map((s) => <option key={s.id} value={String(s.id)}>{s.label}</option>)}
                </select>
              </div>
            )}

            {form.triggerType === "deal_idle_in_stage" && (
              <>
                <div>
                  <label className={s.label}>Stage (empty = any)</label>
                  <select className={s.field} value={form.stageId} onChange={(e) => set("stageId", e.target.value)}>
                    <option value="">Any stage</option>
                    {stages.map((s) => <option key={s.id} value={String(s.id)}>{s.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.label}>Idle days</label>
                  <input type="number" min={1} className={s.field} value={form.idleDays} onChange={(e) => set("idleDays", e.target.value)} />
                </div>
              </>
            )}
            {form.triggerType === "lead_idle" && (
              <>
                <div>
                  <label className={s.label}>Lead stage (empty = any open)</label>
                  <select className={s.field} value={form.leadIdleStatus} onChange={(e) => set("leadIdleStatus", e.target.value)}>
                    <option value="">Any</option>
                    {leadStatuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className={s.label}>Days since last contact</label>
                  <input type="number" min={1} className={s.field} value={form.idleDays} onChange={(e) => set("idleDays", e.target.value)} />
                </div>
              </>
            )}
          </div>
          {(form.triggerType === "deal_idle_in_stage" || form.triggerType === "lead_idle") && (
            <p className={`${k.muted} ${s.hint}`}>
              Timed triggers are checked by the daily run (07:00 UTC); a rule runs once per lead or stage.
            </p>
          )}
      </section>

      {/* Conditions */}
      <section className={k.card}>
          <div className={s.stepHead}>
            <h3 className={k.h2}>Conditions (optional, all must match)</h3>
            <button type="button" onClick={addCondition} className={k.btn}>
              <Plus style={{ width: 12, height: 12 }} /> Condition
            </button>
          </div>
          {form.conditions.length === 0 ? (
            <p className={k.muted}>No conditions: the rule runs on every such event.</p>
          ) : (
            <div className="space-y-2">
              {form.conditions.map((c, i) => {
                const noValue = c.op === "is_empty" || c.op === "is_not_empty";
                return (
                  <div key={i} className={s.condRow}>
                    <select className={s.field} style={{ flex: 1 }} value={c.field} onChange={(e) => updateCondition(i, { field: e.target.value })}>
                      {condFields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </select>
                    <select className={s.field} style={{ width: 130 }} value={c.op} onChange={(e) => updateCondition(i, { op: e.target.value })}>
                      {OPS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                    </select>
                    <input className={s.field} style={{ flex: 1, opacity: noValue ? 0.4 : 1 }} value={c.value} disabled={noValue}
                      onChange={(e) => updateCondition(i, { value: e.target.value })} placeholder={noValue ? "-" : "value"} />
                    <button type="button" onClick={() => removeCondition(i)} title="Delete" aria-label="Delete" className={`${k.btn} ${k.btnIcon}`}>
                      <X style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
      </section>

      {/* Action */}
      <section className={k.card}>
          <h3 className={k.h2}>Action</h3>
          <div className="space-y-3">
            <div>
              <label className={s.label}>Action type</label>
              <select className={s.field} value={form.actionType} onChange={(e) => set("actionType", e.target.value)}>
                <option value="create_task">Create task</option>
                <option value="send_email">Send email</option>
                <option value="change_lead_status">Change lead stage</option>
                <option value="assign_lead">Set lead owner</option>
                <option value="webhook_out">Call webhook (POST JSON)</option>
              </select>
            </div>

            {form.actionType === "change_lead_status" && (
              <div>
                <label className={s.label}>New stage</label>
                <select className={s.field} value={form.toStatus2} onChange={(e) => set("toStatus2", e.target.value)}>
                  <option value="">pick one</option>
                  {leadStatuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <p className={`${k.muted} ${s.hint}`}>Works with lead triggers only. A stage set this way does not start another rule (no chaining).</p>
              </div>
            )}
            {form.actionType === "assign_lead" && (
              <div>
                <label className={s.label}>Owner</label>
                <select className={s.field} value={form.assignedToId} onChange={(e) => set("assignedToId", e.target.value)}>
                  <option value="">pick one</option>
                  {users.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
                </select>
              </div>
            )}
            {form.actionType === "webhook_out" && (
              <div>
                <label className={s.label}>Webhook URL</label>
                <input className={s.field} value={form.webhookUrl} onChange={(e) => set("webhookUrl", e.target.value)} placeholder="https://n8n.example.com/webhook/…" />
                <p className={`${k.muted} ${s.hint}`}>POST JSON: event, lead, job, company and person IDs, fields. 5 s time limit. <strong>https://</strong> only: there is no auth header, so put the secret in the URL.</p>
              </div>
            )}

            {form.actionType === "send_email" ? (
              <>
                <div>
                  <label className={s.label}>Subject</label>
                  <input className={s.field} value={form.subjectTemplate} onChange={(e) => set("subjectTemplate", e.target.value)} placeholder="e.g. Ajánlatunk: {company}" />
                </div>
                <div>
                  <label className={s.label}>Message</label>
                  <textarea className={`${s.field} ${s.textarea}`} value={form.bodyTemplate} onChange={(e) => set("bodyTemplate", e.target.value)} placeholder={"Tisztelt Cím!\n\n..."} />
                </div>
                <p className={k.muted}>
                  Placeholders: {"{company}"}, {"{message}"}, {"{sourceApp}"}. The recipient is the email of the
                  lead or company&apos;s main contact. The Resend integration must be set up.
                </p>
                <label className={s.toggle}>
                  <input type="checkbox" checked={form.sendOnce} onChange={(e) => set("sendOnce", e.target.checked)} />
                  Send only once per recipient
                </label>
              </>
            ) : form.actionType !== "create_task" ? null : (
              <>
                <div>
                  <label className={s.label}>Task title</label>
                  <input className={s.field} value={form.titleTemplate} onChange={(e) => set("titleTemplate", e.target.value)} placeholder="e.g. Lead megkeresése: {company}" />
                  <p className={`${k.muted} ${s.hint}`}>Placeholders: {"{company}"}, {"{message}"}, {"{sourceApp}"}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={s.label}>Type</label>
                    <select className={s.field} value={form.taskType} onChange={(e) => set("taskType", e.target.value)}>
                      {TASK_TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={s.label}>Category</label>
                    <select className={s.field} value={form.category} onChange={(e) => set("category", e.target.value)}>
                      {CATEGORIES.map((c) => <option key={c.v} value={c.v}>{c.l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={s.label}>Due (in days)</label>
                    <input type="number" min={0} className={s.field} value={form.dueInDays} onChange={(e) => set("dueInDays", e.target.value)} placeholder="e.g. 1" />
                  </div>
                  <div>
                    <label className={s.label}>Due (minutes)</label>
                    <input type="number" min={1} className={s.field} value={form.dueInMinutes} onChange={(e) => set("dueInMinutes", e.target.value)} placeholder="e.g. 60" />
                  </div>
                  <div>
                    <label className={s.label}>Owner</label>
                    <select className={s.field} value={form.assignedToId} onChange={(e) => set("assignedToId", e.target.value)}>
                      <option value="">None</option>
                      {users.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={s.label}>Description (optional)</label>
                  <input className={s.field} value={form.descriptionTemplate} onChange={(e) => set("descriptionTemplate", e.target.value)} placeholder="e.g. New lead from {sourceApp}." />
                </div>
              </>
            )}
          </div>
      </section>

      {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}

      <div className={s.footer}>
        <button type="button" onClick={onCancel} disabled={pending} className={k.btn}>Cancel</button>
        <button type="submit" disabled={pending} className={`${k.btn} ${k.btnPrimary}`}>
          {pending ? "Saving…" : editing ? "Save" : "Create"}
        </button>
      </div>
    </form>
  );
}
