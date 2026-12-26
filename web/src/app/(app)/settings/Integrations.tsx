import { SettingsNote } from "@/components/access/Access";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import type { CalendarState } from "./CalendarSetup";
import { IntegrationSection } from "./IntegrationSection";
import { INTEGRATIONS, PLANNED } from "./integrations";

export function Integrations({ connected, calendar }: { connected: string[]; calendar: CalendarState }) {
  return (
    <>
      <SettingsNote />
      {INTEGRATIONS.map((i) => <IntegrationSection key={i.slug} integration={i} connected={connected.includes(i.slug)} calendar={i.slug === "google_calendar" ? calendar : undefined} />)}
      <Section title="Planned">
        <ul className={f.lines}>{PLANNED.map((p) => <li key={p.name} className={f.line}><span>{p.name} <span className={f.muted}>{p.description}</span></span></li>)}</ul>
      </Section>
    </>
  );
}
