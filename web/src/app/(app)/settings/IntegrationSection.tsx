"use client";

import { useState } from "react";
import { sendResendTest } from "@/app/actions/email";
import { disconnectIntegration, saveIntegrationCredential } from "@/app/actions/integrations";
import { SettingsFields } from "@/components/access/Access";
import { Field } from "@/components/frame/Field";
import { FormEnd } from "@/components/frame/FormEnd";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { CalendarSetup, type CalendarState } from "./CalendarSetup";
import type { Integration } from "./integrations";
import s from "./settings.module.css";

/** One service: whether it is connected, and what connects it. */
export function IntegrationSection({ integration, connected, calendar }: { integration: Integration; connected: boolean; calendar?: CalendarState }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useBusy(() => setFailed(true));

  function sendTest() {
    setTest(null);
    setFailed(false);
    start(async () => {
      const res = await sendResendTest().catch(() => ({ error: "Could not send the test email." }));
      setTest(res && "error" in res && res.error ? { ok: false, text: res.error } : { ok: true, text: "Test email sent to the sender address: check your inbox." });
    });
  }
  function save(e: React.FormEvent) {
    e.preventDefault();
    setFailed(false);
    start(async () => {
      await saveIntegrationCredential(integration.slug, values);
      setOpen(false);
      setValues({});
    });
  }

  return (
    <Section title={integration.name} count={<span className={s.state} data-on={connected || undefined}>{connected ? "Connected" : "Not connected"}</span>}
      action={
        <span className={s.buttons}>
          <SettingsFields>
            {connected && integration.testable && <button type="button" className="btn sm" onClick={sendTest} disabled={pending}>{pending ? "Working..." : "Send test"}</button>}
            {connected
              ? <button type="button" className="btn sm" onClick={() => { setFailed(false); start(async () => { await disconnectIntegration(integration.slug); }); }} disabled={pending} aria-label={`Disconnect ${integration.name}`}>Disconnect</button>
              : <button type="button" className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Connect ${integration.name}`}>Connect</button>}
          </SettingsFields>
        </span>
      }>
      <div className={s.body}>
        <p className={f.hint}>{integration.description}{integration.docsUrl && <> <a href={integration.docsUrl} target="_blank" rel="noopener noreferrer" aria-label={`${integration.name}: open the documentation`} className={f.link}>Documentation</a></>}</p>
        {test && <p role="status" aria-live="polite" className={test.ok ? f.ok : f.error}>{test.text}</p>}
        {failed && !open && <p className={f.error} role="alert">{NOT_SAVED}</p>}
        {open && (
          <form onSubmit={save} className={f.form}>
            {integration.fields.map((x) => (
              <Field key={x.key} label={x.label}>
                <input className="input-ds" type={x.type ?? "text"} autoComplete="off" value={values[x.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [x.key]: e.target.value }))} placeholder={x.placeholder} />
              </Field>
            ))}
            <FormEnd result={failed ? { error: NOT_SAVED } : null} pending={pending} disabled={!Object.values(values).some(Boolean)}><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></FormEnd>
          </form>
        )}
        {calendar && <CalendarSetup calendar={calendar} connected={connected} />}
      </div>
    </Section>
  );
}
