import { Bone } from "./Bone";
import { PageHeader } from "./PageHeader";
import { Sheet } from "./Sheet";
import s from "./skeleton.module.css";

/** loading.tsx of a list: the same header and sheet, so nothing jumps when the page arrives. */
export function ListSkeleton({ at, band, rows = 14 }: { at: string; /** The height of the band the page will have. */ band?: number; rows?: number }) {
  return (
    <>
      <PageHeader at={at} />
      <Sheet>
        {band && <div className={s.band} style={{ height: band }} />}
        <div className={s.tools}><Bone w={64} /><Bone w={48} /><Bone w={72} /></div>
        <div role="status" aria-label="Loading">
          <div className={s.head} />
          {Array.from({ length: rows }, (_, i) => <div key={i} className={s.row}><Bone w={`${30 - (i % 4) * 5}%`} /><Bone w="10%" /><Bone w="14%" /><Bone w="8%" /></div>)}
        </div>
      </Sheet>
    </>
  );
}
