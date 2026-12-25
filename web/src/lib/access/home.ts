/**
 * The one business that this server's own settings belong to: the sending mailbox (IMAP_*), the Resend webhook secret
 * and the daily jobs that use them. Not for anything a person does: that is currentTenantId() (./current.ts), and an
 * app key carries its own. Before a second business goes live, each use of this constant needs a per-business answer.
 */
export const HOME_TENANT_ID = 1;

/**
 * An address or key in the server's own settings where one business's data is sent (chat, webhook). It belongs to the
 * home business: for any other one it is "not set", so their leads and texts never land there.
 */
export const homeSetting = (tenantId: number, name: string): string | undefined =>
  tenantId === HOME_TENANT_ID ? process.env[name] || undefined : undefined;
