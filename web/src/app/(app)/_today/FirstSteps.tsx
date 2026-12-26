import Link from "next/link";
import { Section } from "@/components/frame/Section";
import s from "./first-steps.module.css";

const STEPS = [
  { href: "/import", what: "Import companies and people", note: "A CSV or Excel file" },
  { href: "/settings/issuer", what: "Fill in who the offers are from", note: "Name, address, tax number" },
  { href: "/settings/profile", what: "Fill in who the emails are from", note: "Name, email, phone" },
  { href: "/settings/sales", what: "Set your own rules and fields", note: "First call, offers, payment days" },
];

/** A business with nothing in it yet: what to do first. */
export function FirstSteps() {
  return (
    <div className={s.root}>
      <Section title="First steps">
        <ul className={s.list}>{STEPS.map((x) => <li key={x.href}><Link href={x.href} className={s.row}><b>{x.what}</b><span>{x.note}</span></Link></li>)}</ul>
      </Section>
    </div>
  );
}
