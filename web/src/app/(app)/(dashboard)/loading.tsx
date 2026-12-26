import { Bone } from "@/components/frame/Bone";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AddTask } from "../_today/AddTask";
import { CreateLeadButton } from "../leads/CreateLeadButton";
import s from "../_today/dashboard.module.css";

const Rows = ({ n, side }: { n: number; side?: boolean }) => <>{Array.from({ length: n }, (_, i) => <div key={i} className={side ? s.boneShort : s.bone}><Bone w="12%" /><Bone w={`${46 - (i % 3) * 8}%`} /><Bone w="14%" /></div>)}</>;

/** The header, the band and the columns of the dashboard, so nothing moves when it arrives. */
export default function Loading() {
  return (
    <>
      <PageHeader at="/" quiet={<AddTask />} main={<CreateLeadButton />} />
      <Sheet>
        <div className={s.boneBand} />
        <Columns label="Loading" sideWidth={400} side={<div className={s.bones}><Rows n={9} side /></div>}><div className={s.bones} role="status" aria-label="Loading"><Rows n={12} /></div></Columns>
      </Sheet>
    </>
  );
}
