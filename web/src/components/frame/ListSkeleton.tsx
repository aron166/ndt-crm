import type { CSSProperties, ReactNode } from "react";
import { Bone } from "./Bone";
import { ListOrRecord } from "./ListOrRecord";
import { RecordSkeleton } from "./RecordSkeleton";
import { Sheet } from "./Sheet";
import { SkeletonHeader } from "./SkeletonHeader";
import s from "./skeleton.module.css";

/** loading.tsx of a list: the same header and sheet, so nothing jumps when the page arrives. */
export function ListSkeleton({ at, band, bandPhone = band, rows = 14, main, recordBand }: {
  at: string;
  /** The height of the band the page will have. */
  band?: number;
  /** Its height on a phone, when it is another one. */
  bandPhone?: number;
  rows?: number;
  /** The main button of the page as <MainOff>. A link may be the real one: it leaves the page anyway. */
  main?: ReactNode;
  /** The band of the records under this list (see RecordSkeleton). */
  recordBand?: number;
}) {
  return (
    <ListOrRecord at={at} record={<RecordSkeleton at={at} band={recordBand} />} list={<>
      <SkeletonHeader at={at} main={main} />
      <Sheet>
        {band && <div className={`${s.band} ${s.listBand}`} style={{ "--h": `${band}px`, "--h-phone": `${bandPhone}px` } as CSSProperties} />}
        <div className={s.tools}><Bone w={64} /><Bone w={48} /><Bone w={72} /></div>
        <div role="status" aria-label="Loading">
          <div className={s.head} />
          {Array.from({ length: rows }, (_, i) => <div key={i} className={s.row}><Bone w={`${30 - (i % 4) * 5}%`} /><Bone w="10%" /><Bone w="14%" /><Bone w="8%" /></div>)}
        </div>
      </Sheet>
    </>} />
  );
}
