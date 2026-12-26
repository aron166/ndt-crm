import Link from "next/link";
import { Phone } from "lucide-react";
import { BandPart } from "@/components/frame/BandPart";
import { telHref } from "@/lib/phone";
import type { ComingDay } from "@/lib/dashboard/coming";
import { Dial } from "./Dial";
import type { Need, NextUp } from "./needs";
import s from "./next-call.module.css";

/** The one thing to do now. With no call left it says what is booked next. */
export function NextCall({ next, booked, coming, fresh }: { next: NextUp | null; booked: Need[]; coming: ComingDay[]; fresh: boolean }) {
  if (next) return <Call next={next} />;
  if (fresh) {
    return (
      <BandPart title="Next call">
        <p className={s.name}>Nobody to call yet</p>
        <p className={s.line}>Bring in the customers you have.</p>
        <div className={s.acts}><Link href="/import" className="btn primary">Import a list</Link></div>
      </BandPart>
    );
  }
  const today = booked[0], day = coming.find((d) => d.booked.length > 0), later = day?.booked[0];
  const then = today ? { ...today, when: `today ${today.when}` } : later ? { ...later, when: `${day!.label}, ${hour(later.at)}` } : null;
  return (
    <BandPart title={then ? "Next booked" : "Next call"} note={then?.when}>
      <h3 className={s.name}>{then ? <Link href={then.href}>{then.name}</Link> : "No calls due"}</h3>
      {then?.what && <p className={s.line}>{then.what}</p>}
      <div className={s.acts}>
        {then && <Link href={then.href} className="btn primary">Open</Link>}
        <Link href="/companies/past" className={then ? "btn" : "btn primary"}>Call a past client</Link>
      </div>
    </BandPart>
  );
}

const hour = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" }).format(d);

function Call({ next }: { next: NextUp }) {
  const { lead, href } = next;
  const who = [lead.personName !== lead.name ? lead.personName : null, lead.town, !lead.phone && "No phone number"].filter(Boolean).join(", ");
  const isLead = href.startsWith("/leads/");
  return (
    <BandPart>
      <article aria-labelledby="next-call" key={next.key}>
        <div className={s.head}>
          <h2 id="next-call">Next call</h2>
          {next.when && <strong data-late={next.late || undefined}>{next.when}</strong>}
          {next.what && <span title={next.what}>{next.what}</span>}
        </div>
        <h3 className={s.name} title={next.name}><Link href={href}>{next.name}</Link></h3>
        {lead.asked ? <p className={s.asked} title={lead.asked}>“{lead.asked}”</p> : isLead && <p className={s.line}>No message from them</p>}
        {who && <p className={s.line}>{who}</p>}
        <div className={s.acts}>
          {lead.phone && telHref(lead.phone)
            ? <Dial phone={lead.phone} name={next.name} href={href} className={`btn primary ${s.call}`}><Phone aria-hidden />{lead.phone}</Dial>
            : <Link href={href} className={`btn primary ${s.call}`}>Open</Link>}
          {isLead && <Link href={`${href}&mode=call`} className="btn">Log a call</Link>}
        </div>
      </article>
    </BandPart>
  );
}
