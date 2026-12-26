import type { CSSProperties, ReactNode } from "react";
import { Bone } from "./Bone";
import { Columns } from "./Columns";
import { PageHeader } from "./PageHeader";
import { Sheet } from "./Sheet";
import s from "./skeleton.module.css";

const Lines = ({ n }: { n: number }) => <div className={s.lines}>{Array.from({ length: n }, (_, i) => <Bone key={i} w={`${78 - (i % 3) * 16}%`} />)}</div>;

/** loading.tsx of a record: breadcrumb, band, main column and rail. */
export function RecordSkeleton({ at, band = 241, bandPhone = band, main }: {
  at: string;
  /** The height of the band, 0 for a page without one. */
  band?: number;
  /** Its height on a phone, when it is another one. */
  bandPhone?: number;
  /** The main button of the page. What it does depends on the record, so pass it disabled, with the same icon and words. */
  main?: ReactNode;
}) {
  return (
    <>
      <PageHeader at={at} named={band > 0} record={<>{band === 0 && <span className="sr-only">Loading</span>}<Bone w={180} h={16} /></>} main={main} />
      <Sheet>
        {band > 0 && <div className={`${s.band} ${s.listBand}`} style={{ "--h": `${band}px`, "--h-phone": `${bandPhone}px` } as CSSProperties}><h1 className="sr-only">Loading</h1></div>}
        <Columns label="Loading" side={<Lines n={8} />}><Lines n={10} /></Columns>
      </Sheet>
    </>
  );
}
