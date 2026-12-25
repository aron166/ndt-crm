// What a person on the customer's side is in one opportunity. PURE, shared by the screens and the server.
export const PERSON_ROLES = ["decides", "asked", "pays", "on_site"] as const;
export type PersonRole = (typeof PERSON_ROLES)[number];
export const PERSON_ROLE_LABEL: Record<PersonRole, string> = { decides: "Decides", asked: "Asked", pays: "Pays", on_site: "On site" };

/** Unknown values are dropped, the order is always the same, each once. */
export const cleanRoles = (roles: readonly unknown[]): PersonRole[] => PERSON_ROLES.filter((r) => roles.includes(r));
/** The main contact is the one who decides or the one who asked, never only the one who pays. */
export const canBeMain = (roles: readonly string[]): boolean => roles.includes("decides") || roles.includes("asked");
