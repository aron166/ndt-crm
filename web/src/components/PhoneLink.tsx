import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";
import s from "./phone-link.module.css";

/** A number in a table: words with a mouse, a round 44 button on a phone. Put it in a column with phone: "act". */
export function PhoneLink({ phone, name }: { phone: string | null; name: string }) {
  const tel = telHref(phone);
  if (!tel) return phone ? <span className={s.text}>{phone}</span> : null;
  return <a href={tel} className={s.link} aria-label={`Call ${name}, ${phone}`}><Phone size={16} aria-hidden /><span className={s.text}>{phone}</span></a>;
}
