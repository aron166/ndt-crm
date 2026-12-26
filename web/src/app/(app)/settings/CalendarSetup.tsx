"use client";

import { useState } from "react";
import { disconnectMyCalendar } from "@/app/actions/callbacks";
import f from "@/components/frame/form.module.css";
import { FormError } from "@/components/ui/FormError";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";
import { CopyLine } from "./CopyLine";
import s from "./settings.module.css";

export interface CalendarState { redirectUri: string; scope: string; userConnected: boolean; result: string | null }

const RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Your calendar is connected." },
  bad_state: { ok: false, text: "The connection expired or was invalid, try again." },
  denied: { ok: false, text: "Google did not grant access." },
  missing_scope: { ok: false, text: "Allow calendar access at Google too, then try again." },
  not_configured: { ok: false, text: "Save the Client ID and Client secret first." },
};

/** What only the calendar needs: the answer Google sent back, the person's own connection, and the guide. */
export function CalendarSetup({ calendar, connected }: { calendar: CalendarState; connected: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy(() => setError(NOT_SAVED));
  const disconnect = () => { setError(null); start(async () => { const res = await disconnectMyCalendar(); if ("error" in res) setError(res.error ?? null); }); };
  const result = calendar.result ? RESULT[calendar.result] ?? { ok: false, text: "Connection failed." } : null;
  return (
    <>
      {result && <p role="status" aria-live="polite" className={result.ok ? f.ok : f.error}>{result.text}</p>}
      {connected && (
        <div className={f.actions}>
          {calendar.userConnected
            ? <button type="button" className="btn" disabled={pending} onClick={disconnect}>Disconnect my calendar</button>
            : <a className="btn primary" href="/api/google-calendar/connect">Connect calendar</a>}
        </div>
      )}
      <FormError>{error}</FormError>
      <details className={s.guide}>
        <summary>Setup guide, once, in Google Cloud</summary>
        <ol>
          <li>Open the Google Cloud Console and create a project, or pick one.</li>
          <li>APIs &amp; Services, Library: find the Google Calendar API and press Enable.</li>
          <li>OAuth consent screen: type External (Internal also works for Workspace accounts), enter the app name and support email. Under Scopes add: <CopyLine value={calendar.scope} label="Copy the scope" /> While the app is in testing, add the accounts that use the calendar under Test users.</li>
          <li>Credentials, Create credentials, OAuth client ID: application type Web application.</li>
          <li>Paste exactly this address into Authorized redirect URIs: <CopyLine value={calendar.redirectUri} label="Copy the address" /></li>
          <li>Save the Client ID and Client secret here with the Connect button.</li>
          <li>Then everyone presses Connect calendar with their own account.</li>
        </ol>
      </details>
    </>
  );
}
