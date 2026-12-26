import { Section } from "@/components/frame/Section";
import { formatDateTime } from "@/lib/utils";
import s from "./conversations.module.css";

export interface Conversation { id: number; channel: string; summary: string | null; startedAt: string | Date; agent: { name: string } | null; messages: { id: number; role: string; content: string }[] }

/** What they said to an assistant of ours, each one opens on a tap. */
export function Conversations({ rows, name }: { rows: Conversation[]; name: string }) {
  return (
    <Section title="Conversations with an assistant" count={rows.length}>
      {rows.map((v) => (
        <details key={v.id} className={s.talk}>
          <summary>{[v.summary ?? v.channel, v.agent?.name, formatDateTime(v.startedAt)].filter(Boolean).join(", ")}</summary>
          {v.messages.map((m) => <p key={m.id}><strong>{m.role === "user" ? name : v.agent?.name ?? "Assistant"}: </strong>{m.content}</p>)}
        </details>
      ))}
    </Section>
  );
}
