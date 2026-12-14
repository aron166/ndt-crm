// Ajánlattevő adatai: the issuer printed on every árajánlat.
// Hungarian copy is PROPOSAL until Áron approves it.
import { getOfferIssuer } from "@/app/actions/offer-issuer";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { OfferIssuerForm } from "./OfferIssuerForm";

export const metadata = { title: "Ajánlattevő adatai: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function OfferIssuerPage() {
  const issuer = await getOfferIssuer();
  const init = Object.fromEntries(Object.entries(issuer).map(([key, v]) => [key, v ?? ""])) as Record<keyof typeof issuer, string>;
  return (
    <div className={`mount ${s.stack}`}>
      <PageHeader
        title="Ajánlattevő adatai"
        help="Ezek az adatok minden árajánlaton megjelennek. A cégadatok csak akkor kerülnek a dokumentumra, ha ki vannak töltve."
      />
      <section className={k.card}>
        <OfferIssuerForm initial={init} />
      </section>
    </div>
  );
}
