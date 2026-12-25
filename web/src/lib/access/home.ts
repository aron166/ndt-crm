/**
 * The one business that this server's own settings belong to: the sending mailbox (IMAP_*), the Resend webhook secret
 * and the daily jobs that use them. Not for anything a person does: that is currentTenantId() (./current.ts), and an
 * app key carries its own. Before a second business goes live, each use of this constant needs a per-business answer.
 */
export const HOME_TENANT_ID = 1;
