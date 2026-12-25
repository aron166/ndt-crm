"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { upsertStage, deleteStage, createPipeline, reorderStages } from "@/app/actions/deals";
import { upsertCustomField, deleteCustomField } from "@/app/actions/custom-fields";
import { Plus, Trash2, GripVertical, ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@astryxdesign/core/Badge";
import { Input } from "@/components/ui/input";
import { DEFAULT_STAGE_COLORS as STAGE_COLORS, DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import k from "@/components/astryx/page.module.css";
import s from "./setup.module.css";

interface Stage {
  id: number; name: string; color: string;
  probability: number; position: number;
  isTerminalWon: boolean; isTerminalLost: boolean;
}

const FIELD_TYPES = [
  { value: "text",          label: "Szöveg" },
  { value: "number",        label: "Szám" },
  { value: "date",          label: "Dátum" },
  { value: "single_select", label: "Választó (egy)" },
  { value: "multi_select",  label: "Választó (több)" },
];

interface CustomField {
  id: number; key: string; label: string; type: string;
  required: boolean; position: number; options: unknown;
}

interface Pipeline {
  id: number; name: string;
  stages: Stage[];
  customFields: CustomField[];
}

interface PipelineSetupClientProps {
  pipelines: Pipeline[];
}

function StageRow({
  stage,
  pipelineId,
  dragHandle,
}: {
  stage: Stage;
  pipelineId: number;
  dragHandle?: React.HTMLAttributes<HTMLSpanElement> & { draggable?: boolean };
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(stage.name);
  const [color, setColor] = useState(stage.color);
  const [probability, setProbability] = useState(stage.probability);
  const [isTerminalWon, setIsTerminalWon] = useState(stage.isTerminalWon);
  const [isTerminalLost, setIsTerminalLost] = useState(stage.isTerminalLost);
  const [isPending, startTransition] = useTransition();

  function save() {
    const data = new FormData();
    data.set("pipelineId", String(pipelineId));
    data.set("stageId", String(stage.id));
    data.set("name", name);
    data.set("color", color);
    data.set("probability", String(probability));
    data.set("position", String(stage.position));
    data.set("isTerminalWon", String(isTerminalWon));
    data.set("isTerminalLost", String(isTerminalLost));
    startTransition(async () => { await upsertStage(data); setEditing(false); router.refresh(); });
  }

  function handleDelete() {
    if (!confirm(`Törlöd a(z) "${stage.name}" fázist? A benne lévő dealek fázis nélküliek lesznek.`)) return;
    startTransition(async () => { await deleteStage(stage.id); router.refresh(); });
  }

  if (!editing) {
    return (
      <div
        className={s.stageRow}
        onClick={() => setEditing(true)}
      >
        <span
          {...dragHandle}
          onClick={(e) => e.stopPropagation()}
          title="Húzd az átrendezéshez"
          style={{ display: "flex", flexShrink: 0, cursor: dragHandle ? "grab" : "default", touchAction: "none" }}
        >
          <GripVertical style={{ width: 14, height: 14, color: "var(--ui-text-muted)" }} />
        </span>
        <span style={{ width: 10, height: 10, borderRadius: "50%", background: stage.color, flexShrink: 0 }} />
        <span className={s.rowLabel} style={{ fontSize: 14, color: "var(--ui-text)" }}>{stage.name}</span>
        <span style={{ fontSize: 14, color: "var(--ui-text-muted)", fontVariantNumeric: "tabular-nums" }}>{stage.probability}%</span>
        {stage.isTerminalWon && <Badge variant="success" label="Nyert" />}
        {stage.isTerminalLost && <Badge variant="error" label="Veszített" />}
        <button onClick={(e) => { e.stopPropagation(); handleDelete(); }}
          className={`${k.btn} ${k.btnIcon}`}
          aria-label="Fázis törlése" // PROPOSAL copy
          title="Fázis törlése"
        >
          <Trash2 style={{ width: 13, height: 13 }} />
        </button>
      </div>
    );
  }

  return (
    <div className={s.editCard}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={s.label}>Fázis neve</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className={s.label}>Valószínűség %</label>
          <Input type="number" value={probability} onChange={(e) => setProbability(parseInt(e.target.value) || 0)} min={0} max={100} />
        </div>
      </div>

      <div>
        <label className={s.label}>Szín</label>
        <div className="flex gap-2 flex-wrap">
          {STAGE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={s.swatch}
              aria-label={`Szín: ${c}`} // PROPOSAL copy
              onClick={() => setColor(c)}
            >
              <span style={{
                width: 24, height: 24, borderRadius: "50%", background: c,
                outline: color === c ? `2px solid ${c}` : "none", outlineOffset: 2,
                // affordance, not decoration — keep a literal radius in both themes so the selected swatch stays visible
                boxShadow: color === c ? `0 0 8px ${c}` : "none",
              }} />
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-4 text-sm" style={{ color: "var(--ui-text)" }}>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={isTerminalWon} onChange={(e) => { setIsTerminalWon(e.target.checked); if (e.target.checked) setIsTerminalLost(false); setProbability(e.target.checked ? 100 : probability); }} />
          Nyert (lezárt)
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={isTerminalLost} onChange={(e) => { setIsTerminalLost(e.target.checked); if (e.target.checked) setIsTerminalWon(false); setProbability(e.target.checked ? 0 : probability); }} />
          Veszített (lezárt)
        </label>
      </div>

      <div className="flex gap-2">
        <button type="button" className={k.btn} onClick={() => setEditing(false)}>Mégse</button>
        <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={save} disabled={isPending}>
          {isPending ? "Mentés..." : "Mentés"}
        </button>
      </div>
    </div>
  );
}

function StagesList({ stages, pipelineId }: { stages: Stage[]; pipelineId: number }) {
  const router = useRouter();
  const [items, setItems] = useState(stages);
  const [prevStages, setPrevStages] = useState(stages);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [, startTransition] = useTransition();

  // Re-sync when the server sends a fresh order (after router.refresh()).
  // Render-phase sync — the React-recommended alternative to a setState effect.
  if (prevStages !== stages) {
    setPrevStages(stages);
    setItems(stages);
  }

  function handleDrop() {
    if (dragIndex === null || overIndex === null || dragIndex === overIndex) {
      setDragIndex(null); setOverIndex(null);
      return;
    }
    const prev = items;
    const next = [...items];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(overIndex, 0, moved);
    setItems(next);
    setDragIndex(null); setOverIndex(null);
    const orderedIds = next.map((s) => s.id);
    startTransition(async () => {
      const res = await reorderStages(pipelineId, orderedIds);
      if (res?.error) setItems(prev); // revert optimistic order if the server rejected it
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      {items.map((stage, i) => {
        const showIndicator = dragIndex !== null && overIndex === i && dragIndex !== i;
        return (
          <div
            key={stage.id}
            onDragOver={(e) => { e.preventDefault(); setOverIndex(i); }}
            onDrop={handleDrop}
            style={{
              opacity: dragIndex === i ? 0.4 : 1,
              borderTop: `2px solid ${showIndicator ? "var(--ui-mark)" : "transparent"}`,
              borderRadius: 2,
              transition: "opacity .15s",
            }}
          >
            <StageRow
              stage={stage}
              pipelineId={pipelineId}
              dragHandle={{
                draggable: true,
                onDragStart: () => setDragIndex(i),
                onDragEnd: () => { setDragIndex(null); setOverIndex(null); },
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function CustomFieldRow({ field, pipelineId }: { field: CustomField; pipelineId: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(field.label);
  const [type, setType] = useState(field.type);
  const [required, setRequired] = useState(field.required);
  const [options, setOptions] = useState(
    Array.isArray(field.options) ? (field.options as string[]).join("\n") : ""
  );
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const needsOptions = type === "single_select" || type === "multi_select";

  function save() {
    const data = new FormData();
    data.set("pipelineId", String(pipelineId));
    data.set("fieldId", String(field.id));
    data.set("key", field.key);
    data.set("label", label);
    data.set("type", type);
    data.set("required", String(required));
    data.set("position", String(field.position));
    if (needsOptions) data.set("options", options);
    startTransition(async () => {
      const r = await upsertCustomField(data);
      if (r.error) { setError(r.error); return; }
      setError(null); setEditing(false); router.refresh();
    });
  }

  function handleDelete() {
    if (!confirm(`Törlöd a(z) "${field.label}" mezőt? A mentett értékek elvesznek.`)) return;
    startTransition(async () => { await deleteCustomField(field.id); router.refresh(); });
  }

  if (!editing) {
    return (
      <div
        className={s.stageRow}
        onClick={() => setEditing(true)}
      >
        <span className={s.code}>
          {field.type}
        </span>
        <span className={s.rowLabel} style={{ fontSize: 14, color: "var(--ui-text)" }}>{field.label}</span>
        <span className={s.code}>{field.key}</span>
        {field.required && <Badge variant="error" label="kötelező" />}
        <button onClick={(e) => { e.stopPropagation(); handleDelete(); }}
          className={`${k.btn} ${k.btnIcon}`}
          aria-label="Mező törlése" // PROPOSAL copy
          title="Mező törlése"
        >
          <Trash2 style={{ width: 13, height: 13 }} />
        </button>
      </div>
    );
  }

  return (
    <div className={s.editCard}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={s.label}>Mező neve</label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div>
          <label className={s.label}>Típus</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={s.field}
          >
            {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </div>
      {needsOptions && (
        <div>
          <label className={s.label}>Opciók (soronként egy)</label>
          <textarea
            value={options}
            onChange={(e) => setOptions(e.target.value)}
            rows={4}
            placeholder={"Opció 1\nOpció 2\nOpció 3"}
            className={s.field} style={{ resize: "vertical" }}
          />
        </div>
      )}
      <label className="flex items-center gap-2 cursor-pointer" style={{ fontSize: 14, color: "var(--ui-text)" }}>
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        Kötelező mező
      </label>
      {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={k.btn} onClick={() => setEditing(false)}>Mégse</button>
        <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={save} disabled={isPending}>Mentés</button>
      </div>
    </div>
  );
}

function AddCustomFieldForm({ pipelineId, position, onDone }: { pipelineId: number; position: number; onDone: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [type, setType] = useState("text");
  const [options, setOptions] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const needsOptions = type === "single_select" || type === "multi_select";

  function handleAdd() {
    if (!label.trim()) return;
    const data = new FormData();
    data.set("pipelineId", String(pipelineId));
    data.set("label", label.trim());
    data.set("type", type);
    data.set("required", "false");
    data.set("position", String(position));
    if (needsOptions) data.set("options", options);
    startTransition(async () => {
      const r = await upsertCustomField(data);
      if (r.error) { setError(r.error); return; }
      setError(null); setLabel(""); setType("text"); onDone(); router.refresh();
    });
  }

  return (
    <div className={s.editCard}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={s.label}>Mező neve</label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="pl. NDT módszer" autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleAdd()} />
        </div>
        <div>
          <label className={s.label}>Típus</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className={s.field}
          >
            {FIELD_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </div>
      {needsOptions && (
        <div>
          <label className={s.label}>Opciók (soronként egy)</label>
          <textarea rows={3} value={options} onChange={(e) => setOptions(e.target.value)}
            placeholder={"UT\nRT\nMT"}
            className={s.field} style={{ resize: "vertical" }} />
        </div>
      )}
      {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={k.btn} onClick={onDone}>Mégse</button>
        <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={handleAdd} disabled={isPending || !label.trim()}>Hozzáadás</button>
      </div>
    </div>
  );
}

export function PipelineSetupClient({ pipelines }: PipelineSetupClientProps) {
  const router = useRouter();
  const [newPipelineName, setNewPipelineName] = useState("");
  const [addingStage, setAddingStage] = useState<number | null>(null);
  const [addingField, setAddingField] = useState<number | null>(null);
  const [expandedFields, setExpandedFields] = useState<Set<number>>(new Set());
  const [newStageName, setNewStageName] = useState("");
  const [newStageColor, setNewStageColor] = useState<string>(DEFAULT_DATA_COLOR);
  const [isPending, startTransition] = useTransition();

  function handleNewPipeline(e: React.FormEvent) {
    e.preventDefault();
    if (!newPipelineName.trim()) return;
    const data = new FormData();
    data.set("name", newPipelineName.trim());
    startTransition(async () => { await createPipeline(data); setNewPipelineName(""); router.refresh(); });
  }

  function handleAddStage(pipelineId: number, position: number) {
    if (!newStageName.trim()) return;
    const data = new FormData();
    data.set("pipelineId", String(pipelineId));
    data.set("name", newStageName.trim());
    data.set("color", newStageColor);
    data.set("probability", "50");
    data.set("position", String(position));
    data.set("isTerminalWon", "false");
    data.set("isTerminalLost", "false");
    startTransition(async () => { await upsertStage(data); setNewStageName(""); setAddingStage(null); router.refresh(); });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      {pipelines.map((pipeline) => (
        <div key={pipeline.id} className={s.panel}>
          <div className={s.panelHead}>
            <div className={s.panelTitle}>{pipeline.name}</div>
            <button
              className={k.btn}
              onClick={() => setAddingStage(pipeline.id)}
            >
              <Plus style={{ width: 12, height: 12 }} /> Fázis hozzáadása
            </button>
          </div>
          <div className={s.panelPad}>
            <StagesList stages={pipeline.stages} pipelineId={pipeline.id} />

            {addingStage === pipeline.id && (
              <div className={s.editCard}>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={s.label}>Fázis neve</label>
                    <Input
                      value={newStageName}
                      onChange={(e) => setNewStageName(e.target.value)}
                      placeholder="pl. Döntéshozó"
                      autoFocus
                      onKeyDown={(e) => e.key === "Enter" && handleAddStage(pipeline.id, pipeline.stages.length)}
                    />
                  </div>
                  <div>
                    <label className={s.label}>Szín</label>
                    <div className="flex gap-2 flex-wrap pt-1">
                      {STAGE_COLORS.slice(0, 6).map((c) => (
                        <button key={c} type="button" className={s.swatch} aria-label={`Szín: ${c}`} /* PROPOSAL copy */ onClick={() => setNewStageColor(c)}>
                          <span style={{ width: 20, height: 20, borderRadius: "50%", background: c, outline: newStageColor === c ? `2px solid ${c}` : "none", outlineOffset: 2 }} />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={k.btn} onClick={() => setAddingStage(null)}>Mégse</button>
                  <button type="button" className={`${k.btn} ${k.btnPrimary}`} onClick={() => handleAddStage(pipeline.id, pipeline.stages.length)} disabled={isPending}>
                    Hozzáadás
                  </button>
                </div>
              </div>
            )}

            {pipeline.stages.length === 0 && addingStage !== pipeline.id && (
              <p style={{ fontSize: 14, color: "var(--ui-text-muted)", textAlign: "center", padding: "24px 0" }}>
                Nincs fázis. Adj hozzá egyet a pipeline működéséhez.
              </p>
            )}
          </div>

          {/* Custom fields section */}
          <div style={{ borderTop: "1px solid var(--ui-border)" }}>
            <button
              className={s.toggleBtn}
              onClick={() => setExpandedFields((prev) => {
                const next = new Set(prev);
                next.has(pipeline.id) ? next.delete(pipeline.id) : next.add(pipeline.id);
                return next;
              })}
            >
              {expandedFields.has(pipeline.id)
                ? <ChevronDown style={{ width: 14, height: 14 }} />
                : <ChevronRight style={{ width: 14, height: 14 }} />
              }
              Egyéni mezők
              <span style={{ fontSize: 14, color: "var(--ui-text-muted)", marginLeft: 4, fontVariantNumeric: "tabular-nums" }}>
                {pipeline.customFields.length}
              </span>
            </button>

            {expandedFields.has(pipeline.id) && (
              <div className={s.panelPad} style={{ paddingTop: 0 }}>
                {pipeline.customFields.map((f) => (
                  <CustomFieldRow key={f.id} field={f} pipelineId={pipeline.id} />
                ))}
                {addingField === pipeline.id ? (
                  <AddCustomFieldForm
                    pipelineId={pipeline.id}
                    position={pipeline.customFields.length}
                    onDone={() => setAddingField(null)}
                  />
                ) : (
                  <button
                    className={s.textBtn}
                    onClick={() => setAddingField(pipeline.id)}
                  >
                    <Plus style={{ width: 12, height: 12 }} /> Mező hozzáadása
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ))}

      {/* New pipeline */}
      <div className={s.panel}>
        <div className={s.panelHead}><div className={s.panelTitle}>Új folyamat</div></div>
        <div className={s.panelPad}>
          <form onSubmit={handleNewPipeline} className="flex gap-3">
            <Input
              value={newPipelineName}
              onChange={(e) => setNewPipelineName(e.target.value)}
              placeholder="pl. BirdsView Pilots"
              style={{ maxWidth: 300 }}
            />
            <button type="submit" className={`${k.btn} ${k.btnPrimary}`} disabled={isPending || !newPipelineName.trim()}>
              Létrehozás
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
