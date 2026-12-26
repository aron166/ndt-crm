import { Bone } from "./Bone";
import { PageHeader } from "./PageHeader";
import { Sheet } from "./Sheet";
import s from "./skeleton.module.css";

/** loading.tsx of a page of forms or text. */
export function FormSkeleton({ at }: { at: string }) {
  return (
    <>
      <PageHeader at={at} />
      <Sheet narrow><div className={s.lines} role="status" aria-label="Loading">{[160, 420, 380, 120, 440, 400, 360].map((w, i) => <Bone key={i} w={w} />)}</div></Sheet>
    </>
  );
}
