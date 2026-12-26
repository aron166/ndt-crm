import { Bone } from "./Bone";
import { Columns } from "./Columns";
import { PageHeader } from "./PageHeader";
import { Sheet } from "./Sheet";
import s from "./skeleton.module.css";

const Lines = ({ n }: { n: number }) => <div className={s.lines}>{Array.from({ length: n }, (_, i) => <Bone key={i} w={`${78 - (i % 3) * 16}%`} />)}</div>;

/** loading.tsx of a record: breadcrumb, band, main column and rail. */
export function RecordSkeleton({ at, band = 220 }: { at: string; /** The height of the band, 0 for a page without one. */ band?: number }) {
  return (
    <>
      <PageHeader at={at} record={<><span className="sr-only">Loading</span><Bone w={180} h={16} /></>} />
      <Sheet>
        {band > 0 && <div className={s.band} style={{ height: band }} />}
        <Columns label="Loading" side={<Lines n={8} />}><Lines n={10} /></Columns>
      </Sheet>
    </>
  );
}
