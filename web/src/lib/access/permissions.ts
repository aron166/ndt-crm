// What a person may do in one business. Client-safe: no database, no session.
//
// Every signed-in member sees and edits the daily work: people, companies, leads, offers, tasks, calls. Only what goes
// beyond that is a permission. A role is a preset; a membership's `allow` and `deny` are that person's exceptions, and
// deny wins. To add one: a line here, a role below if a preset should have it, and requirePermission() in the action.

export const PERMISSIONS = {
  "records.delete": "Delete people, companies, leads, jobs, offers and content",
  "records.export": "Download lists as a file",
  "campaigns.operate": "Load or undo campaign members in bulk, settle stuck e-mails",
  "settings.manage": "Change how the business works: stages, fields, prices, scripts, automations, connections",
  "api_keys.manage": "Create, change and revoke app keys",
  "members.manage": "Change other people's details and what they may do",
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLES = ["admin", "manager", "member"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ALL_PERMISSIONS,
  manager: ["records.delete", "records.export", "campaigns.operate"],
  member: [],
};

/** Role preset, plus `allow`, minus `deny`. An unknown role or permission name gives nothing. */
export function permissionsOf(m: { role: string; allow?: readonly string[]; deny?: readonly string[] }): Permission[] {
  const preset: readonly string[] = (ROLES as readonly string[]).includes(m.role) ? ROLE_PERMISSIONS[m.role as Role] : [];
  return ALL_PERMISSIONS.filter((p) => (preset.includes(p) || m.allow?.includes(p)) && !m.deny?.includes(p));
}

const DENIED: Record<Permission, string> = {
  "records.delete": "Your role cannot delete. Ask an admin.",
  "records.export": "Your role cannot download lists. Ask an admin.",
  "campaigns.operate": "This needs the admin or manager role.",
  "settings.manage": "Your role cannot change settings. Ask an admin.",
  "api_keys.manage": "Only an admin can manage app keys.",
  "members.manage": "Only an admin can change someone else's details.",
};
export const deniedMessage = (p: Permission) => DENIED[p];
