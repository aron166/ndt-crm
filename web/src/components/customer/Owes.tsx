import { money as huf } from "@/lib/money";
import type { CustomerMoney } from "@/lib/work/customer-money";
import t from "./record.module.css";

/** "720,000 Ft, 4 days late". */
export function Owes({ money: { owes, lateDays } }: { money: CustomerMoney }) {
  return <span className={lateDays > 0 ? t.late : undefined}>{huf(owes)}{lateDays > 0 && `, ${lateDays} ${lateDays === 1 ? "day" : "days"} late`}</span>;
}
