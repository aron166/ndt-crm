"use client";

import { useState, useTransition } from "react";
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

interface Integration {
  slug: string;
  name: string;
  description: string;
  category: string;
  fields: { key: string; label: string; placeholder: string; type?: string }[];
  docsUrl?: string;
  available: boolean;
  testable?: boolean;
  /** Shows the "Explee szinkron" button (admin-only on the server). */
  syncable?: boolean;
}

const INTEGRATIONS: Integration[] = [
  {
    slug: "google_maps",
    name: "Google Maps",
    description: "Cégcímek geocoding, távolságszámítás, térképwidget a céglapon.",
    category: "Helyszín",
    available: true,
    docsUrl: "https://console.cloud.google.com/apis/library/maps-backend.googleapis.com",
    fields: [{ key: "apiKey", label: "API kulcs", placeholder: "AIza..." }],
  },
  {
    slug: "google_calendar",
    name: "Google Calendar",
    description: "Az ütemezett hívások eseményként bekerülnek a felelős Google Naptárába, emlékeztetővel. Ha a felelős még nem kapcsolta össze a naptárát, annak a naptárába kerül, aki a hívást beütemezte.",
    category: "Naptár",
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
    description: "Kimenő emailek küldése a CRM-ből; minden küldés interakcióként naplózódik.",
    category: "Kommunikáció",
    available: true,
    testable: true,
    docsUrl: "https://resend.com/api-keys",
    fields: [
      { key: "apiKey", label: "API kulcs", placeholder: "re_...", type: "password" },
      { key: "fromEmail", label: "Feladó email", placeholder: "peter.z.nagy@controllabor.hu" },
      { key: "fromName", label: "Feladó név", placeholder: "Nagy Péter" },
    ],
  },
  {
    slug: "explee",
    name: "Explee",
    description: "A hidegmegkeresések válaszai: akit érdekel, leadként kerül a CRM-be a teljes levélváltással, felelőse Péter. Aki nemet mond, annak a levelei a cégénél maradnak meg. Az Explee-be semmit nem ír, csak olvas.",
    category: "Lead források",
    available: true,
    testable: true,
    syncable: true,
    docsUrl: "https://api.explee.com/public/api/llms.txt",
    fields: [
      { key: "apiKey", label: "API kulcs", placeholder: "Explee API kulcs", type: "password" },
    ],
  },
  {
    slug: "twilio",
    name: "Twilio",
    description: "Hívásnapló és SMS integrálása az interakció-feedbe.",
    category: "Kommunikáció",
    available: false,
    fields: [],
  },
  {
    slug: "szamlazz",
    name: "Számlázz.hu",
    description: "Számlák importja és valós idejű szinkronizáció.",
    category: "Pénzügy",
    available: false,
    fields: [],
  },
  {
    slug: "nav",
    name: "NAV Online Számla",
    description: "Közvetlen NAV adatkapcsolat számla-validációhoz.",
    category: "Pénzügy",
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

// PROPOSAL copy (guide and messages)
const GCAL_RESULT: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "A naptárad össze van kapcsolva." },
  bad_state: { ok: false, text: "Az összekapcsolás lejárt vagy érvénytelen volt, próbáld újra." },
  denied: { ok: false, text: "A Google nem adott hozzáférést." },
  missing_scope: { ok: false, text: "A Google-nál a naptár-hozzáférést is engedélyezni kell, próbáld újra." },
  not_configured: { ok: false, text: "Előbb mentsd el a Client ID-t és a Client secretet." },
};

function CopyLine({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className={s.intro}>
      <code className={s.code}>{value}</code>
      <button type="button" className={`${k.btn} ${k.btnIcon}`} aria-label="Másolás"
        onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </span>
  );
}

function CalendarSection({ calendar, connected }: { calendar: CalendarSetup; connected: boolean }) {
  const [isPending, startTransition] = useTransition();
  const result = calendar.result ? GCAL_RESULT[calendar.result] ?? { ok: false, text: "Az összekapcsolás nem sikerült." } : null;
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
              Saját naptár leválasztása
            </button>
          ) : (
            <a className={`${k.btn} ${k.btnPrimary}`} href="/api/google-calendar/connect">Naptár összekapcsolása</a>
          )}
        </div>
      )}
      <details open={!connected}>
        <summary className={s.label}>Beállítási útmutató (egyszer kell, a Google Cloudban)</summary>
        <ol className={k.muted}>
          <li>Nyisd meg a Google Cloud Console-t, és hozz létre egy projektet (vagy válassz egy meglévőt).</li>
          <li>APIs &amp; Services, Library: keresd meg a Google Calendar API-t, és kapcsold be (Enable).</li>
          <li>OAuth consent screen: típusa External (Workspace-fióknál Internal is lehet), add meg az alkalmazás nevét és a támogatási e-mail-címet. A Scopes részhez vedd fel ezt: <CopyLine value={calendar.scope} /> Amíg az alkalmazás tesztüzemben van, a Test users közé vedd fel a naptárat használó fiókokat.</li>
          <li>Credentials, Create credentials, OAuth client ID: az alkalmazás típusa Web application.</li>
          <li>Az Authorized redirect URIs mezőbe pontosan ezt a címet másold be: <CopyLine value={calendar.redirectUri} /></li>
          <li>A kapott Client ID-t és Client secretet a Csatlakozás gombbal mentsd el itt.</li>
          <li>Ezután mindenki a saját fiókjával kattintson a Naptár összekapcsolása gombra.</li>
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
  const [isPending, startTransition] = useTransition();
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function handleTest() {
    setTestMsg(null);
    startTransition(async () => {
      if (integration.slug === "explee") {
        const res = await testExpleeConnection().catch(() => ({ error: "A teszt nem sikerült.", text: undefined }));
        setTestMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: res.text ?? "" });
        return;
      }
      const res = await sendResendTest().catch(() => ({ error: "Nem sikerült elküldeni a teszt emailt." }));
      setTestMsg(res && "error" in res && res.error
        ? { ok: false, text: res.error }
        : { ok: true, text: "Teszt email elküldve a feladó címre: nézd meg a postafiókod." });
    });
  }

  function handleSync() {
    setTestMsg(null);
    startTransition(async () => {
      const res = await runExpleeSync().catch(() => ({ error: "A szinkron nem sikerült.", text: undefined }));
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
              <span className={`${k.muted} font-mono-ndt`}>hamarosan</span>
            )}
          </div>
          <p className={`${k.muted} ${s.desc}`}>
            {integration.description}
          </p>
        </div>

        {integration.available && (
          <div className={s.actions}>
            {integration.docsUrl && (
              // PROPOSAL copy: aria-label "Dokumentáció megnyitása" for the icon-only docs link
              <a href={integration.docsUrl} target="_blank" rel="noopener noreferrer"
                aria-label="Dokumentáció megnyitása" className={`${k.btn} ${k.btnIcon}`}>
                <ExternalLink style={{ width: 13, height: 13 }} />
              </a>
            )}
            {connected ? (
              <>
                {integration.testable && (
                  <button onClick={handleTest} disabled={isPending} className={k.btn}>
                    {isPending ? "Folyamatban..." : integration.slug === "explee" ? "Teszt" : "Teszt küldése"}
                  </button>
                )}
                {integration.syncable && (
                  <button onClick={handleSync} disabled={isPending} className={k.btn}>
                    Explee szinkron
                  </button>
                )}
                <button onClick={handleDisconnect} disabled={isPending} className={k.btn}>
                  Lecsatlakozás
                </button>
              </>
            ) : (
              <button onClick={() => setExpanded((e) => !e)} className={k.btn}>
                Csatlakozás
              </button>
            )}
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
              Mégsem
            </button>
            <button
              onClick={handleSave}
              disabled={isPending || !Object.values(values).some(Boolean)}
              className={`${k.btn} ${k.btnPrimary}`}
            >
              Mentés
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
          {!appKey.isActive && <span className={s.bad}>visszavonva</span>}
          {appKey.isActive && <span className={s.ok}>aktív</span>}
          {appKey.scopes === null && <span className={s.pill}>örökölt: csak a régi útvonalak</span>}
        </div>
        <div className={k.muted}>
          {appKey.label ? `${appKey.label} · ` : ""}létrehozva {new Date(appKey.createdAt).toLocaleDateString("hu-HU")} · {appKey.lastUsedAt ? `utoljára ${formatRelativeTime(appKey.lastUsedAt)}` : "még nem használt"}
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
              <button className={k.btn} disabled={isPending} onClick={() => { setEditing(false); setErr(""); }}>Mégsem</button>
              <button
                className={`${k.btn} ${k.btnPrimary}`}
                disabled={isPending || draft.length === 0}
                onClick={() => run(() => updateAppApiKeyScopes(appKey.id, draft), () => setEditing(false), setErr)}
              >
                Mentés
              </button>
            </div>
          </div>
        )}
        {confirming && !editing && err && <div className={s.alert} role="alert">{err}</div>}
      </div>
      {appKey.isActive && !editing && (
        <div className={s.actions}>
          {appKey.scopes !== null && <button className={k.btn} disabled={isPending} onClick={() => { setDraft(appKey.scopes ?? []); setErr(""); setEditing(true); setConfirming(false); }}>Jogosultságok</button>}
          {confirming ? (
            <>
              <span className={s.bad}>Biztosan visszavonod?</span>
              <button className={k.btn} disabled={isPending} onClick={() => run(() => revokeAppApiKey(appKey.id), () => setConfirming(false), setErr)}>Igen, visszavonom</button>
              <button className={k.btn} disabled={isPending} onClick={() => { setConfirming(false); setErr(""); }}>Mégsem</button>
            </>
          ) : (
            <button className={k.btn} disabled={isPending} onClick={() => { setConfirming(true); setErr(""); }}>
              <Trash2 style={{ width: 13, height: 13 }} /> Visszavonás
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
  const [isPending, startTransition] = useTransition();

  if (!canManageKeys) {
    // PROPOSAL copy
    return <div className={`${k.muted} ${s.narrow}`}>Az app kulcsokat csak adminisztrátor kezelheti.</div>;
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
      {/* PROPOSAL copy */}
      <div className={`${k.muted} ${s.intro}`}>
        <KeyRound style={{ width: 14, height: 14, color: "var(--ui-mark)", flexShrink: 0 }} />
        <span>Per-app kulcsok a CRM API-hoz. A kulcs csak hash-elve tárolódik, így a teljes érték egyszer jelenik meg, létrehozáskor.</span>
      </div>

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>Új kulcs</h2>
        <div className={s.form}>
          <div className={s.fieldGrid}>
            <div>
              <label className={s.label} htmlFor="appkey-slug">App azonosító</label>
              <input id="appkey-slug" value={appSlug} onChange={(e) => setAppSlug(e.target.value)} placeholder="corvid" className={`${s.field} ${s.mono}`} />
            </div>
            <div>
              <label className={s.label} htmlFor="appkey-label">Címke (opcionális)</label>
              <input id="appkey-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Corvid összekötő" className={s.field} />
            </div>
          </div>
          <div className={s.scopeHead}>
            <span className={s.label}>Jogosultságok</span>
            <button type="button" className={k.btn} onClick={() => setScopes([...CORVID_PRESET])}>Corvid előbeállítás</button>
          </div>
          <ScopePicker value={scopes} onChange={setScopes} disabled={isPending} />
          {error && <div className={s.alert} role="alert">{error}</div>}
          <div className={s.footer}>
            <button onClick={handleCreate} disabled={isPending || !appSlug.trim() || scopes.length === 0} className={`${k.btn} ${k.btnPrimary}`}>
              <Plus style={{ width: 13, height: 13 }} />
              Kulcs létrehozása
            </button>
          </div>
        </div>
      </section>

      {created && (
        <section className={`${s.created} ${s.narrow}`}>
          <div className={s.warnLine}>
            <AlertTriangle size={13} aria-hidden="true" /> Másold ki most: ez az érték többé nem jelenik meg, és nem kérhető le újra.
          </div>
          <div className={s.keyLine}>
            <code className={s.keyValue}>{created.plaintext}</code>
            <button onClick={copyKey} className={k.btn}>
              {copied ? <Check style={{ width: 13, height: 13, color: "var(--ui-success-text)" }} /> : <Copy style={{ width: 13, height: 13 }} />}
              {copied ? "Másolva" : "Másolás"}
            </button>
          </div>
          <div className={s.footer}>
            <button className={`${k.btn} ${k.btnPrimary}`} onClick={() => { setCreated(null); setCopied(false); }}>Kész, elmentettem</button>
          </div>
        </section>
      )}

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>Kulcsok</h2>
        {appKeys.length === 0 ? (
          <div className={k.muted}>Még nincs kulcs.</div>
        ) : (
          <div>
            {appKeys.map((appKey) => <KeyRow key={appKey.id} appKey={appKey} isPending={isPending} run={run} />)}
          </div>
        )}
      </section>

      <section className={`${k.card} ${s.narrow}`}>
        <h2 className={k.h2}>Napló</h2>
        {keyAudit.length === 0 ? (
          <div className={k.muted}>Még nincs bejegyzés.</div>
        ) : (
          keyAudit.map((l) => (
            <div key={l.id} className={`${k.muted} ${s.auditLine}`}>
              {new Date(l.at).toLocaleString("hu-HU")} · {l.by ?? "ismeretlen"} · <span className="font-mono-ndt">{l.appSlug ?? "-"}</span> · {l.change}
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
        Általános
      </button>
      <button type="button" aria-pressed={tab === "integrations"} className={`${s.tab} ${tab === "integrations" ? s.tabOn : ""}`} onClick={() => setTab("integrations")}>
        Integrációk
        {connectedIntegrations.length > 0 && (
          <span className={s.count}>{connectedIntegrations.length}</span>
        )}
      </button>
      <button type="button" aria-pressed={tab === "apikeys"} className={`${s.tab} ${tab === "apikeys" ? s.tabOn : ""}`} onClick={() => setTab("apikeys")}>
        API kulcsok
        {appKeys.filter((ak) => ak.isActive).length > 0 && (
          <span className={s.count}>{appKeys.filter((ak) => ak.isActive).length}</span>
        )}
      </button>
    </div>
  );

  return (
    <div className={`mount ${s.stack}`}>
      <PageHeader
        title="Beállítások"
        views={tabs}
        actions={<><Link href="/settings/profile" className={k.btn}>Feladó profil</Link><Link href="/settings/issuer" className={k.btn}>Ajánlattevő adatai</Link><Link href="/settings/suppressions" className={k.btn}>Tiltólista</Link></>}
      />

      {tab === "general" && (
        <section className={`${k.card} ${s.narrow}`}>
          <h2 className={k.h2}>Bérlő</h2>
          <div className={k.kv}>
            <span>Cégnév</span>
            <span>{tenant?.name ?? "-"}</span>
          </div>
          <div className={k.kv}>
            <span>Slug</span>
            <span className="font-mono-ndt">{tenant?.slug ?? "-"}</span>
          </div>
          <div className={`${k.kv} ${s.divider}`}>
            <span>Helm CRM verzió</span>
            <span className={`font-mono-ndt ${s.accent}`}>dev · Next.js 16 + Supabase</span>
          </div>
        </section>
      )}

      {tab === "apikeys" && <ApiKeysSection appKeys={appKeys} canManageKeys={canManageKeys} keyAudit={keyAudit} />}

      {tab === "integrations" && (
        <div className={`mount ${s.stack}`}>
          <div className={`${k.muted} ${s.intro}`}>
            <Zap style={{ width: 14, height: 14, color: "var(--ui-mark)" }} />
            API kulcsok titkosítva tárolódnak. Integrációk bővíthetők: minden új integrációhoz csak egy <code className={s.code}>/lib/integrations/&lt;slug&gt;.ts</code> fájl kell.
          </div>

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
