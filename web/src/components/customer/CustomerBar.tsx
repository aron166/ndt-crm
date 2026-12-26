import { Mail, NotebookPen } from "lucide-react";
import { CallLink } from "./CallLink";
import { PhoneBar } from "./PhoneBar";

/** On a phone: call, log, mail. */
export function CustomerBar({ phone, onLog, onMail }: { phone: string | null; onLog: () => void; /** Missing without an address. */ onMail?: () => void }) {
  return (
    <PhoneBar>
      {phone ? <CallLink phone={phone} /> : <button type="button" className="btn primary" onClick={onLog}><NotebookPen aria-hidden />Log a call</button>}
      {phone && <button type="button" className="btn icon" aria-label="Log a call" onClick={onLog}><NotebookPen aria-hidden /></button>}
      {onMail && <button type="button" className="btn icon" aria-label="Write an email" onClick={onMail}><Mail aria-hidden /></button>}
    </PhoneBar>
  );
}
