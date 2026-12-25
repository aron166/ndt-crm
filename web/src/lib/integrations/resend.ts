import "server-only";
import { db } from "@/lib/db";
import { decrypt, isEncrypted } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/report-error";
import { recomputeCloseness } from "@/lib/enrichment/recompute";
import { isAddressSuppressed, SUPPRESSED_ERROR } from "@/lib/suppression";

// ponytail: no ctx system yet (tenant-decoupling is queued item #1), so callers
// that genuinely have no tenant in hand still pass DEFAULT_TENANT_ID. The point
// of threading it is that the ONE caller with a real tenant — the app-key'd
// public /api/leads intake — stops silently sending through tenant 1's account.
export const DEFAULT_TENANT_ID = 1;
const RESEND_ENDPOINT = "https://api.resend.com/emails";

export interface ResendConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string | null;
}

function dec(raw: string | undefined): string | null {
  if (!raw) return null;
  return isEncrypted(raw) ? decrypt(raw) : raw;
}

/** Read + decrypt the tenant's Resend credentials (Settings → Integrations). */
export async function getResendConfig(tenantId: number): Promise<ResendConfig | null> {
  const cred = await db.integrationCredential.findUnique({
    where: { tenantId_integrationSlug: { tenantId, integrationSlug: "resend" } },
  });
  if (!cred?.isActive) return null;
  const c = cred.credentials as Record<string, string>;
  const apiKey = dec(c.apiKey);
  const fromEmail = dec(c.fromEmail);
  if (!apiKey || !fromEmail) return null;
  return { apiKey, fromEmail, fromName: dec(c.fromName) };
}

export async function isConnected(tenantId: number): Promise<boolean> {
  return (await getResendConfig(tenantId)) !== null;
}

export interface SendEmailInput {
  /** Whose Resend account sends it, and whose interaction log records it. */
  tenantId: number;
  to: string;
  subject: string;
  text: string;
  replyTo?: string | null;
  /** Context to attach the logged interaction to. */
  companyId?: number | null;
  personId?: number | null;
  /** Skip the interaction log (used for connection test sends). */
  skipLog?: boolean;
  /** Display name on the From line instead of the tenant's (e.g. the lead's owner). Address unchanged. */
  fromName?: string | null;
  /** Files to attach (Resend: base64 content). */
  attachments?: { filename: string; content: string }[];
  /** Extra mail headers (e.g. List-Unsubscribe). */
  headers?: Record<string, string>;
  /** Resend Idempotency-Key HTTP header: a retried call does not send twice. */
  idempotencyKey?: string;
}

/** Send a test email to the configured From address to verify the credentials. */
export async function sendTestEmail(tenantId: number): Promise<SendEmailResult> {
  const config = await getResendConfig(tenantId);
  if (!config) return { ok: false, error: "A Resend integráció nincs beállítva." };
  return sendEmail({
    tenantId,
    to: config.fromEmail,
    subject: "Helm CRM: teszt email",
    text: "Ez egy teszt üzenet a Helm CRM-ből. Ha megkaptad, a Resend integráció működik.",
    skipLog: true,
  });
}

export type SendEmailResult =
  /** `warning` is set when the email went out but logging it failed (reported). */
  | { ok: true; id: string; warning?: string }
  /**
   * `refused`: the mail surely did not go out. Without it nobody knows (no answer, a server error). `known`: the service has had
   * this idempotencyKey already, with another body ("taken") or in a request that still runs ("busy").
   */
  | { ok: false; error: string; refused?: true; known?: "taken" | "busy" };

/**
 * Send an email via Resend and record it as an append-only Interaction
 * (type=email, direction=outbound) against the given person/company — so the
 * CRM keeps a full, immutable communication trail (decisions.md #2).
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const { tenantId } = input;
  const config = await getResendConfig(tenantId);
  if (!config) return { ok: false, error: "A Resend integráció nincs beállítva (Beállítások → Integrációk).", refused: true };

  const to = input.to.trim();
  const subject = input.subject.trim();
  if (!to) return { ok: false, error: "Hiányzó címzett.", refused: true };
  if (!subject) return { ok: false, error: "Hiányzó tárgy.", refused: true };
  // Hard block, not a picker filter: every outbound path (drafts, automations,
  // intro material) ends here, so a do-not-contact address is refused even
  // when a caller queried contacts directly. (SUPPRESSION_LIST_SPEC.md #2.)
  if (await isAddressSuppressed(tenantId, to)) return { ok: false, error: SUPPRESSED_ERROR, refused: true };

  // Strip characters that could break the header; the address always stays the tenant's.
  // RFC 5322: a quoted display name may hold commas, parentheses and accents.
  const displayName = (input.fromName ?? config.fromName)?.replace(/["<>\\\r\n]/g, "").trim() || null;
  const from = displayName ? `"${displayName}" <${config.fromEmail}>` : config.fromEmail;

  let id: string;
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      // A slow Resend must not hold the public intake response (the catch below reports it).
      signal: AbortSignal.timeout(8000),
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text: input.text,
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        ...(input.headers ? { headers: input.headers } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const known = res.status === 409 && input.idempotencyKey ? (/^concurrent/.test(data?.name ?? "") ? "busy" as const : "taken" as const) : null;
      const refused = !known && res.status >= 400 && res.status < 500 && res.status !== 408;
      return { ok: false, error: data?.message || `Resend hiba (${res.status}).`, ...(known ? { known } : {}), ...(refused ? { refused } : {}) };
    }
    id = data?.id ?? "";
    if (!id) return { ok: false, error: "A Resend nem adott vissza üzenetazonosítót." };
  } catch {
    return { ok: false, error: "Nem sikerült kapcsolódni a Resendhez." };
  }

  if (input.skipLog) return { ok: true, id };

  const warning = await logOutboundEmail({
    tenantId, subject, text: input.text, companyId: input.companyId, personId: input.personId,
    source: "resend", providerId: id,
  });
  return { ok: true, id, ...(warning ? { warning } : {}) };
}

/** Append-only interaction log for a sent email (never blocks the send result). Returns a warning when logging failed. */
export async function logOutboundEmail(input: {
  tenantId: number; subject: string; text: string; companyId?: number | null; personId?: number | null;
  source: "resend" | "mailbox"; providerId: string;
}): Promise<string | undefined> {
  const { tenantId, subject, source, providerId } = input;
  const companyId = input.companyId ?? null;
  const personId = input.personId ?? null;
  try {
    const interaction = await db.interaction.create({
      data: {
        tenantId,
        type: "email",
        direction: "outbound",
        notes: `Tárgy: ${subject}\n\n${input.text}`,
        outcome: "elküldve",
        occurredAt: new Date(),
        companyId,
        personId,
      },
    });
    audit("interaction", interaction.id, "create", null,
      { type: "email", direction: "outbound", companyId, personId, source }, { tenantId });
    await recomputeCloseness({ tenantId, companyId, personId });
    if (companyId) {
      await db.company.updateMany({
        where: { id: companyId, tenantId },
        data: { lastInteractionDate: new Date(), updatedAt: new Date() },
      });
    }
  } catch (err) {
    // The email was sent, so this is not a failure, but a hole in the
    // append-only trail must be observable, never silent.
    if (source === "resend") reportError("resend.log", err, { companyId, personId, resendId: providerId });
    else reportError("mailbox.log", err, { companyId, personId, messageId: providerId });
    return "Az email elment, de az utólagos CRM-naplózás nem sikerült.";
  }
  return undefined;
}
