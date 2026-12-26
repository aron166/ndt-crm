import { CalendarClock, Mail, UserPlus } from "lucide-react";
import { CallLink } from "@/components/customer/CallLink";
import { PhoneBar } from "@/components/customer/PhoneBar";

/** On a phone: call, schedule, mail. */
export function LeadBar({ phone, email, closed, onCall, onSchedule, onEmail, onContact }: {
  phone: string | null; email: string | null; closed: boolean; onCall?: () => void; onSchedule: () => void; onEmail: () => void; onContact: () => void;
}) {
  if (closed && !phone && !email) return null;
  return (
    <PhoneBar>
      {phone ? <CallLink phone={phone} onCall={onCall} /> : email ? <button type="button" className="btn primary" onClick={onEmail}><Mail aria-hidden />Write an email</button>
        : <button type="button" className="btn primary" onClick={onContact}><UserPlus aria-hidden />Add a phone number</button>}
      {!closed && <button type="button" className="btn icon" aria-label="Schedule a call" onClick={onSchedule}><CalendarClock aria-hidden /></button>}
      {phone && email && <button type="button" className="btn icon" aria-label="Write an email" onClick={onEmail}><Mail aria-hidden /></button>}
    </PhoneBar>
  );
}
