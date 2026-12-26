/** What went wrong, at the end of a form. Nothing without a message. */
export function FormError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="m-0 rounded-[var(--ui-radius-small)] bg-[var(--ui-danger-surface)] px-3 py-2 text-[var(--ui-danger-text)]">{children}</p>;
}
