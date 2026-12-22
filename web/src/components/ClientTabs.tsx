import { Seg } from "@/components/astryx/PageHeader";

// PROPOSAL copy
const TABS = [
  { key: "companies", label: "Cégek", href: "/companies" },
  { key: "persons", label: "Személyek", href: "/persons" },
  { key: "past", label: "Régi ügyfelek", href: "/companies/past" },
];

/** Ügyfelek is one place with three lists; each keeps its own address. */
export function ClientTabs({ current }: { current: "companies" | "persons" | "past" }) {
  return <Seg label="Ügyfelek" items={TABS} current={current} />;
}
