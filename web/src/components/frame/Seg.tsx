import { Views, type View } from "./Views";

/** The old name of <Views>, for the screens that are not yet redone. */
export function Seg(props: { items: View[]; current: string; label: string }) {
  return <Views {...props} />;
}
