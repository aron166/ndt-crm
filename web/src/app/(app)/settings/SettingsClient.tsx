"use client";

import { useState } from "react";
import { saveIntegrationCredential, disconnectIntegration } from "@/app/actions/integrations";
import { sendResendTest } from "@/app/actions/email";
import { createAppApiKey, revokeAppApiKey, updateAppApiKeyScopes, type AppKeyRow, type AppKeyAuditLine } from "@/app/actions/app-keys";
import { SCOPE_INFO, SCOPE_ORDER, CORVID_PRESET } from "@/lib/app-key-scopes";
import type { AppKeyScope } from "@/lib/app-key-auth";
import { disconnectMyCalendar } from "@/app/actions/callbacks";
import { testExpleeConnection, runExpleeSync } from "@/app/actions/explee";
import { CheckCircle, Circle, ExternalLink, Zap, KeyRound, Copy, Check, Trash2, Plus, AlertTriangle } from "lucide-react";
import Link from "next/link";
import { formatRelativeTime } from "@/lib/utils";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import s from "./settings.module.css";
import { SettingsFields, SettingsNote } from "@/components/access/Access";
import { useBusy } from "@/lib/use-busy";

interface Integration {
  slug: string;
  name: string;
  description: string;
  category: string;
  fields: { key: string; label: string; placeholder: string; type?: string }[];
  docsUrl?: string;
  available: boolean;
  testable?: boolean;
  /** Shows the "Explee sync" button (admin-only on the server). */
  syncable?: boolean;
}

const INTEGRATIONS: Integration[] = [
  {
    slug: "google_maps",
    name: "Google Maps",
    description: "Geocoding company addresses, distances and a map on the company page.",
    category: "Location",
    available: true,
    docsUrl: "https://console.cloud.google.com/apis/library/maps-backend.googleapis.com",
    fields: [{ key: "apiKey", label: "API key", placeholder: "AIza..." }],
  },
  {
    slug: "google_calendar",
    name: "Google Calendar",
    description: "Scheduled calls go into the owner's Google Calendar as events with a reminder. If the owner has not connected a calendar, they go into the calendar of whoever scheduled the call.",
    category: "Calendar",
    available: true,
    docsUrl: "https://console.cloud.google.com/apis/credentials",
    fields: [
      { key: "clientId", label: "Client ID", placeholder: "...apps.googleusercontent.com" },
      { key: "clientSecret", label: "Client secret", placeholder: "GOCSPX-...", type: "password" },
    ],
  },
  {
    slug: "resend",
    name: "Resend (Email)",
    description: "Send emails from the CRM; every send is logged as an interaction.",
    category: "Communication",
    available: true,
    testable: true,
    docsUrl: "https://resend.com/api-keys",
    fields: [
      { key: "apiKey", label: "API key", placeholder: "re_...", type: "password" },
      { key: "fromEmail", label: "Sender email", placeholder: "name@company.com" },
      { key: "fromName", label: "Sender name", placeholder: "Nagy Péter" },
    ],
  },
  {
    slug: "explee",
    name: "Explee",
    description: "Replies to cold outreach: anyone interested becomes a lead with the whole thread, owned by Péter. Emails from those who say no stay on their company. Read only: nothing is written to Explee.",
    category: "Lead sources",
    available: true,
    testable: true,
    syncable: true,
    docsUrl: "https://api.explee.com/public/api/llms.txt",
    fields: [
      { key: "apiKey", label: "API key", placeholder: "Explee API key", type: "password" },
    ],
  },
  {
    slug: "twilio",
    name: "Twilio",
    description: "Call log and SMS in the interaction feed.",
    category: "Communication",
    available: false,
    fields: [],
  },
  {
    slug: "szamlazz",
    name: "Számlázz.hu",
    description: "Invoice import and live sync.",
    category: "Finance",
    available: false,
    fields: [],
  },
  {
    slug: "nav",
    name: "NAV Online Számla",
    description: "Direct NAV data link to validate invoices.",
    category: "Finance",
    available: false,
    fields: [],
  },
];

export interface CalendarSetup { redirectUri: string; scope: string; userConnected: boolean; result: string | null }

interface SettingsClientProps {
  tenant: { id: number; name: string; slug: string } | null;
  connectedIntegrations: string[];
  appKeys: AppKeyRow[];
  canManageKeys: boolean;
  keyAudit: AppKeyAuditLine[];
  calendar: CalendarSetup;
}

const GCAL_RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Your calendar is connected." },
  bad_state: { ok: false, text: "The connection expired or was invalid, try again." },
  denied: { ok: false, text: "Google did not grant access." },
  missing_scope: { ok: false, text: "Allow calendar access at Google too, then try again." },
  not_configured: { ok: false, text: "Save the Client ID and Client secret first." },
};

function CopyLine({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className={s.intro}>
      <code className={s.code}>{value}</code>
      <button type="button" className={`${k.btn} ${k.btnIcon}`} aria-label="Copy"
        onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </span>
  );
}

function CalendarSection({ calendar, connected }: { calendar: CalendarSetup; connected: boolean }) {
  const [isPending, startTransition] = useBusy();
  const result = calendar.result ? GCAL_RESULT[calendar.result] ?? { ok: false, text: "Connection failed." } : null;
  return (
    <div className={s.expand}>
      {result && (
        <p role="status" aria-live="polite" className={`${s.msg} ${result.ok ? s.ok : s.bad}`}>
          {result.ok ? <Check size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />} {result.text}
        </p>
      )}
      {connected && (
        <div className={s.footer}>
          {calendar.userConnected ? (
            <button className={k.btn} disabled={isPending} onClick={() => startTransition(async () => { await disconnectMyCalendar(); })}>
              Disconnect my calendar
            </button>
          ) : (
            <a className={`${k.btn} ${k.btnPrimary}`} href="/api/google-calendar/connect">Connect calendar</a>
          )}
        </div>
      )}
      <details open={!connected}>
        <summary className={s.label}>Setup guide (once, in Google Cloud)</summary>
        <ol className={k.muted}>
          <li>Open the Google Cloud Console and create a project (or pick one).</li>
          <li>APIs &amp; Services, Library: find the Google Calendar API and press Enable.</li>
          <li>OAuth consent screen: type External (Internal also works for Workspace accounts), enter the app name and support email. Under Scopes add: <CopyLine value={calendar.scope} /> While the app is in testing, add the accounts that use the calendar under Test users.</li>
          <li>Credentials, Create credentials, OAuth client ID: application type Web application.</li>
          <li>Paste exactly this address into Authorized redirect URIs: <CopyLine value={calendar.redirectUri} /></li>
          <li>Save the Client ID and Client secret here with the Connect button.</li>
          <li>Then everyone presses Connect calendar with their own account.</li>
        </ol>
      </details>
    </div>
  );
}

function IntegrationCard({
  integration,
  connected,
  calendar,
}: {
  integration: Integration;
  connected: boolean;
  calendar?: CalendarSetup;
}) {
  const [expanded, setExpanded] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useBusy();
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function handleTest() {
    setTestMsg(null);
    startTransition(async () => {
      if (integration.slug === "explee") {
        const res = await testExpleeConnection().catch(() => ({ error: "The test failed.", text: undefined }));
        setTestMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: res.text ?? "" });
        return;
      }
      const res = await sendResendTest().catch(() => ({ error: "Could not send the test email." }));
      setTestMsg(res && "error" in res && res.error
        ? { ok: false, text: res.error }
        : { ok: true, text: "Test email sent to the sender address: check your inbox." });
    });
  }

  function handleSync() {
    setTestMsg(null);
    startTransition(async () => {
      const res = await runExpleeSync().catch(() => ({ error: "Sync failed.", text: undefined }));
      setTestMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: res.text ?? "" });
    });
  }

  function handleSave() {
    startTransition(async () => {
      await saveIntegrationCredential(integration.slug, values);
      setExpanded(false);
      setValues({});
    });
  }

  function handleDisconnect() {
    startTransition(async () => {
      await disconnectIntegration(integration.slug);
    });
  }

  return (
    <div
      className={[
        k.card,
        s.integration,
        connected ? s.connected : "",
        integration.available ? "" : s.unavailable,
      ].join(" ")}
    >
      <div className={s.head}>
        <div className={s.grow}>
          <div className={s.titleLine}>
            {connected
              ? <CheckCircle style={{ width: 14, height: 14, color: "var(--ui-success-text)" }} />
              : <Circle style={{ width: 14, height: 14, color: "var(--ui-text-muted)" }} />
            }
            <span className={s.name}>{integration.name}</span>
            <span className={s.pill}>{integration.category}</span>
            {!integration.available && (
              <span className={`${k.muted} font-mono-ndt`}>coming soon</span>
            )}
          </div>
          <p className={`${k.muted} ${s.desc}`}>
            {integration.description}
          </p>
        </div>

        {integration.available && (
          <div className={s.actions}>
            {integration.docsUrl && (
              <a href={integration.docsUrl} target="_blank" rel="noopener noreferrer"
                aria-label="Open documentation" className={`${k.btn} ${k.btnIcon}`}>
                <ExternalLink style={{ width: 13, height: 13 }} />
              </a>
            )}
            <SettingsFields>
            {connected ? (
              <>
                {integration.testable && (
                  <button onClick={handleTest} disabled={isPending} className={k.btn}>
                    {isPending ? "Working..." : integration.slug === "explee" ? "Test" : "Send test"}
                  </button>
                )}
                {integration.syncable && (
                  <button onClick={handleSync} disabled={isPending} className={k.btn}>
                    Explee sync
                  </button>
                )}
                <button onClick={handleDisconnect} disabled={isPending} className={k.btn}>
                  Disconnect
                </button>
              </>
            ) : (
              <button onClick={() => setExpanded((e) => !e)} className={k.btn}>
                Connect
              </button>
            )}
            </SettingsFields>
          </div>
        )}
      </div>

      {testMsg && (
        <p role="status" aria-live="polite" className={`${s.msg} ${testMsg.ok ? s.ok : s.bad}`}>
          {testMsg.ok ? <Check size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />} {testMsg.text}
        </p>
      )}

      {calendar && <CalendarSection calendar={calendar} connected={connected} />}

      {expanded && integration.fields.length > 0 && (
        <div className={s.expand}>
          {integration.fields.map((f) => (
            <div key={f.key}>
              <label className={s.label}>{f.label}</label>
              <input
                type={f.type ?? "text"}
                value={values[f.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                placeholder={f.placeholder}
                className={`${s.field} ${s.mono}`}
              />
            </div>
          ))}
          <div className={s.footer}>
            <button onClick={() => setExpanded(false)} className={k.btn}>
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isPending || !Object.values(values).some(Boolean)}
              className={`${k.btn} ${k.btnPrimary}`}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ScopePicker({ value, onChange, disabled }: { value: AppKeyScope[]; onChange: (v: AppKeyScope[]) => void; disabled?: boolean }) {
  return (
    <div className={s.scopeList}>
      {SCOPE_ORDER.map((sc) => (
        <label key={sc} className={s.scopeItem}>
          <input
            type="checkbox"
            checked={value.includes(sc)}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked ? [...value, sc] : value.filter((x) => x !== sc))}
          />
          <span className={s.scopeText}>
            <span className={s.scopeName}>{SCOPE_INFO[sc].label}</span>
            <span className={k.muted}>{SCOPE_INFO[sc].hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

type Run = (fn: () => Promise<{ error?: string } | undefined>, onOk: () => void, onErr: (e: string) => void) => void;

function KeyRow({ appKey, isPending, run }: { appKey: AppKeyRow; isPending: boolean; run: Run }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AppKeyScope[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState("");

  return (
    <div className={s.keyRow}>
      <div className={s.keyMain}>
        <div className={s.titleLine}>
          <span className={`font-mono-ndt ${s.keySlug} ${appKey.isActive ? "" : s.revoked}`}>{appKey.appSlug}</span>
          {!appKey.isActive && <span className={s.bad}>revoked</span>}
          {appKey.isActive && <span className={s.ok}>active</span>}
          {appKey.scopes === null && <span className={s.pill}>legacy: old routes only</span>}
        </div>
        <div className={k.muted}>
          {appKey.label ? `${appKey.label} · ` : ""}created {new Date(appKey.createdAt).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" })} · {appKey.lastUsedAt ? `last used ${formatRelativeTime(appKey.lastUsedAt)}` : "never used"}
        </div>
        {appKey.scopes && (
          <div className={s.chips}>
            {appKey.scopes.map((sc) => <span key={sc} className={s.pill}>{SCOPE_INFO[sc]?.label ?? sc}</span>)}
          </div>
        )}
        {editing && (
          <div className={s.expand}>
            <ScopePicker value={draft} onChange={setDraft} disabled={isPending} />
            {err && <div className={s.alert} role="alert">{err}</div>}
            <div className={s.footer}>
              <button className={k.btn} disabled={isPending} onClick={() => { setEditing(false); setErr(""); }}>Cancel</button>
              <button
                className={`${k.btn} ${k.btnPrimary}`}
                disabled={isPending || draft.length === 0}
                onClick={() => run(() => updateAppApiKeyScopes(appKey.id, draft), () => setEditing(false), setErr)}
              >
                Save
              </button>
            </div>
          </div>
        )}
        {confirming && !editing && err && <div className={s.alert} role="alert">{err}</div>}
      </div>
      {appKey.isActive && !editing && (
        <div className={s.actions}>
          {appKey.scopes !== null && <button className={k.btn} disabled={isPending} onClick={() => { setDraft(appKey.scopes ?? []); setErr(""); setEditing(true); setConfirming(false); }}>Permissions</button>}
          {confirming ? (
            <>
              <span className={s.bad}>Revoke this key?</span>
              <button className={k.btn} disabled={isPending} onClick={() => run(() => revokeAppApiKey(appKey.id), () => setConfirming(false), setErr)}>Yes, revoke</button>
              <button className={k.btn} disabled={isPending} onClick={() => { setConfirming(false); setErr(""); }}>Cancel</button>
            </>
          ) : (
            <button className={k.btn} disabled={isPending} onClick={() => { setConfirming(true); setErr(""); }}>
              <Trash2 style={{ width: 13, height: 13 }} /> Revoke
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ApiKeysSection({ appKeys, canManageKeys, keyAudit }: { appKeys: AppKeyRow[]; canManageKeys: boolean; keyAudit: AppKeyAuditLine[] }) {
  const [appSlug, setAppSlug] = useState("");
  const [label, setLabel] = useState("");
  const [scopes, setScopes] = useState<AppKeyScope[]>([]);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ plaintext: string; appSlug: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useBusy();

  if (!canManageKeys) {
    return <div className={`${k.muted} ${s.narrow}`}>Only an admin can manage app keys.</div>;
  }

  function handleCreate() {
    if (!appSlug.trim() || scopes.length === 0) return;
    setError("");
    startTransition(async () => {
      const res = await createAppApiKey(appSlug, label, scopes);
      if ("error" in res && res.error) { setError(res.error); return; }
      if ("plaintext" in res && res.plaintext) {
        setCreated({ plaintext: res.plaintext, appSlug: res.appSlug });
        setAppSlug("");
        setLabel("");
        setScopes([]);
      }
    });
  }

  const run: Run = (fn, onOk, onErr) => {
    startTransition(async () => {
      const res = await fn();
      if (res?.error) onErr(res.error);
      else onOk();
    });
  };

  async function copyKey() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.plaintext);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`mount ${s.stack}`}>
      <div className={`${k.muted} ${s.intro}`}>
        <KeyRound style={{ width: 14, height: 14, color: "var(--ui-mark)", flexShrink: 0 }} />
        <span>Per app keys for the CRM API. Only a hash is stored, so the full value is shown once, when created.</span>
      </div>

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>New key</h2>
        <div className={s.form}>
          <div className={s.fieldGrid}>
            <div>
              <label className={s.label} htmlFor="appkey-slug">App ID</label>
              <input id="appkey-slug" value={appSlug} onChange={(e) => setAppSlug(e.target.value)} placeholder="corvid" className={`${s.field} ${s.mono}`} />
            </div>
            <div>
              <label className={s.label} htmlFor="appkey-label">Label (optional)</label>
              <input id="appkey-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Corvid connector" className={s.field} />
            </div>
          </div>
          <div className={s.scopeHead}>
            <span className={s.label}>Permissions</span>
            <button type="button" className={k.btn} onClick={() => setScopes([...CORVID_PRESET])}>Corvid preset</button>
          </div>
          <ScopePicker value={scopes} onChange={setScopes} disabled={isPending} />
          {error && <div className={s.alert} role="alert">{error}</div>}
          <div className={s.footer}>
            <button onClick={handleCreate} disabled={isPending || !appSlug.trim() || scopes.length === 0} className={`${k.btn} ${k.btnPrimary}`}>
              <Plus style={{ width: 13, height: 13 }} />
              Create key
            </button>
          </div>
        </div>
      </section>

      {created && (
        <section className={`${s.created} ${s.narrow}`}>
          <div className={s.warnLine}>
            <AlertTriangle size={13} aria-hidden="true" /> Copy it now: this value is never shown again and cannot be fetched.
          </div>
          <div className={s.keyLine}>
            <code className={s.keyValue}>{created.plaintext}</code>
            <button onClick={copyKey} className={k.btn}>
              {copied ? <Check style={{ width: 13, height: 13, color: "var(--ui-success-text)" }} /> : <Copy style={{ width: 13, height: 13 }} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className={s.footer}>
            <button className={`${k.btn} ${k.btnPrimary}`} onClick={() => { setCreated(null); setCopied(false); }}>Done, saved it</button>
          </div>
        </section>
      )}

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>Keys</h2>
        {appKeys.length === 0 ? (
          <div className={k.muted}>No keys yet.</div>
        ) : (
          <div>
            {appKeys.map((appKey) => <KeyRow key={appKey.id} appKey={appKey} isPending={isPending} run={run} />)}
          </div>
        )}
      </section>

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>Log</h2>
        {keyAudit.length === 0 ? (
          <div className={k.muted}>No entries yet.</div>
        ) : (
          keyAudit.map((l) => (
            <div key={l.id} className={`${k.muted} ${s.auditLine}`}>
              {new Date(l.at).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · {l.by ?? "unknown"} · <span className="font-mono-ndt">{l.appSlug ?? "-"}</span> · {l.change}
            </div>
          ))
        )}
      </section>
    </div>
  );
}

export function SettingsClient({ tenant, connectedIntegrations, appKeys, canManageKeys, keyAudit, calendar }: SettingsClientProps) {
  const [tab, setTab] = useState<"general" | "integrations" | "apikeys">("general");

  const categories = Array.from(new Set(INTEGRATIONS.map((i) => i.category)));

  const tabs = (
    <div className={s.tabs}>
      <button type="button" aria-pressed={tab === "general"} className={`${s.tab} ${tab === "general" ? s.tabOn : ""}`} onClick={() => setTab("general")}>
        General
      </button>
      <button type="button" aria-pressed={tab === "integrations"} className={`${s.tab} ${tab === "integrations" ? s.tabOn : ""}`} onClick={() => setTab("integrations")}>
        Integrations
        {connectedIntegrations.length > 0 && (
          <span className={s.count}>{connectedIntegrations.length}</span>
        )}
      </button>
      <button type="button" aria-pressed={tab === "apikeys"} className={`${s.tab} ${tab === "apikeys" ? s.tabOn : ""}`} onClick={() => setTab("apikeys")}>
        API keys
        {appKeys.filter((ak) => ak.isActive).length > 0 && (
          <span className={s.count}>{appKeys.filter((ak) => ak.isActive).length}</span>
        )}
      </button>
    </div>
  );

  return (
    <div className={`mount ${s.stack}`}>
      <PageHeader
        title="Settings"
        views={tabs}
        actions={<><Link href="/settings/sales" className={k.btn}>Rules and fields</Link><Link href="/settings/profile" className={k.btn}>Sender profile</Link><Link href="/settings/issuer" className={k.btn}>Issuer details</Link><Link href="/settings/suppressions" className={k.btn}>Suppression list</Link></>}
      />

      {tab === "general" && (
        <section className={`${k.card} ${s.narrow}`}>
          <h2 className={k.h2}>Tenant</h2>
          <div className={k.kv}>
            <span>Company name</span>
            <span>{tenant?.name ?? "-"}</span>
          </div>
          <div className={k.kv}>
            <span>Slug</span>
            <span className="font-mono-ndt">{tenant?.slug ?? "-"}</span>
          </div>
          <div className={`${k.kv} ${s.divider}`}>
            <span>Helm CRM version</span>
            <span className={`font-mono-ndt ${s.accent}`}>dev · Next.js 16 + Supabase</span>
          </div>
        </section>
      )}

      {tab === "apikeys" && <ApiKeysSection appKeys={appKeys} canManageKeys={canManageKeys} keyAudit={keyAudit} />}

      {tab === "integrations" && (
        <div className={`mount ${s.stack}`}>
          <div className={`${k.muted} ${s.intro}`}>
            <Zap style={{ width: 14, height: 14, color: "var(--ui-mark)" }} />
            API keys are stored encrypted. Integrations are extensible: each new one needs only a <code className={s.code}>/lib/integrations/&lt;slug&gt;.ts</code> file.
          </div>

          <SettingsNote />
          {categories.map((cat) => (
            <div key={cat}>
              <div className={s.catTitle}>
                {cat}
              </div>
              <div className={s.grid}>
                {INTEGRATIONS.filter((i) => i.category === cat).map((integration) => (
                  <IntegrationCard
                    key={integration.slug}
                    integration={integration}
                    connected={connectedIntegrations.includes(integration.slug)}
                    calendar={integration.slug === "google_calendar" ? calendar : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
