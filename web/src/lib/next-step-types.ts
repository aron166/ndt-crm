// Safe to import from client components: no database.
export const STEP_TYPES = ["call", "email", "internal"] as const;
export type StepType = (typeof STEP_TYPES)[number];
export const STEP_TYPE_LABEL: Record<StepType, string> = { call: "Call", email: "Email", internal: "Something else" };
