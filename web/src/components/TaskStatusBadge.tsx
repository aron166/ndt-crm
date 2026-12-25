const STATUS_MAP = {
  created:     { label: "To do",      tone: "slate" },
  not_started: { label: "To do",      tone: "slate" },
  in_progress: { label: "In progress", tone: "sky" },
  done:        { label: "Done",   tone: "mint" },
  cancelled:   { label: "Deleted",     tone: "coral" },
} as const;

type TaskStatus = keyof typeof STATUS_MAP;

export function TaskStatusBadge({ status }: { status: string }) {
  const s = STATUS_MAP[status as TaskStatus] ?? STATUS_MAP.created;
  return (
    <span className={`badge-ds dot ${s.tone}`}>{s.label}</span>
  );
}
