import type { ReactNode } from "react";
import { Mail, NotebookPen } from "lucide-react";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import type { CustomerMoney } from "@/lib/work/customer-money";
import { CallLink } from "./CallLink";
import { Owes } from "./Owes";
import { Who } from "./Who";
import t from "./record.module.css";
import v from "./value.module.css";

export interface OpenDeals { /** Open opportunities. */ count: number; /** What they are worth together. */ value: number }

/** The first answer of a company or a person: what is next, who it is, how to reach them, what is open and what they owe. */
export function CustomerBand({ label, name, sub, next, phone, email, addEmail, open, money, onLog, onMail }: {
  label: string; name: string; sub?: ReactNode; next?: ReactNode; phone: string | null; email: string | null; /** Without an address: the way to add one. */ addEmail?: ReactNode; open: OpenDeals; money: CustomerMoney | null;
  /** Missing on a deleted one: then it is only read. */
  onLog?: () => void; onMail?: () => void;
}) {
  return (
    <Band label={label}>
      <BandPart>
        <Who step={next} name={name} sub={sub}>
          {phone && <CallLink phone={phone} />}
          {onLog && <button type="button" className="btn" onClick={onLog}><NotebookPen aria-hidden />Log a call</button>}
          {!email ? addEmail : onMail ? <button type="button" className="btn" onClick={onMail}><Mail aria-hidden />Email</button> : <a href={`mailto:${email}`} className="btn"><Mail aria-hidden />Email</a>}
        </Who>
      </BandPart>
      <BandPart>
        <div className={v.value}>
          <h2 className={v.title}>Open opportunities, net</h2>
          {open.value > 0 ? <Sum size="m" value={Math.round(open.value).toLocaleString("en-GB")} /> : <p className={t.empty}>{open.count > 0 ? "No price yet" : "None"}</p>}
        </div>
        <ul className={`${t.lines} ${v.lines}`}>
          {open.count > 1 && <li>{open.count} opportunities</li>}
          {money && money.owes > 0 && <li>Owes <Owes money={money} /></li>}
          {money && money.paid > 0 && <li>Paid so far {Math.round(money.paid).toLocaleString("en-GB")} Ft</li>}
        </ul>
      </BandPart>
    </Band>
  );
}
