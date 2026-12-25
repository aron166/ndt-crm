// Pipeline status: 0=KUKA 1=Nem hívtuk 2=NV 3=Érdeklődő 4=Nem érdekelt 5=Kéri 6=Folyamatban 7=CL 8=CW
const STATUS_MAP: Record<number, { label: string; tone: string }> = {
  0: { label: "Bin",          tone: "slate" },
  1: { label: "Not called",   tone: "slate" },
  2: { label: "No answer",    tone: "amber" },
  3: { label: "Interested",     tone: "sky" },
  4: { label: "Not interested", tone: "coral" },
  5: { label: "Wants it",         tone: "mint" },
  6: { label: "In progress",  tone: "sky" },
  7: { label: "CL",           tone: "slate" },
  8: { label: "CW",           tone: "mint" },
};

export function PipelineStatusBadge({
  status,
}: {
  status: string | number | null | undefined;
}) {
  const key = status != null ? parseInt(String(status), 10) : 1;
  const s = STATUS_MAP[isNaN(key) ? 1 : key] ?? STATUS_MAP[1];
  return (
    <span className={`badge-ds dot ${s.tone}`}>{s.label}</span>
  );
}
