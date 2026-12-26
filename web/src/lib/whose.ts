/** Whose, from the address to the database: nothing asked is everybody's (undefined), "none" is nobody's. A word nobody knows is no person's number, so it finds nothing. */
export const ownerId = (owner: string | null): number | null | undefined => (!owner ? undefined : owner === "none" ? null : /^\d{1,9}$/.test(owner) ? Number(owner) : -1);
