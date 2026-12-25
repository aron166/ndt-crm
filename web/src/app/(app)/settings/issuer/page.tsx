// Issuer details: the issuer printed on every offer.
import { getOfferIssuer } from "@/app/actions/offer-issuer";
import { PageHeader } from "@/components/astryx/PageHeader";
import k from "@/components/astryx/page.module.css";
import s from "../settings.module.css";
import { OfferIssuerForm } from "./OfferIssuerForm";
import { SettingsGate } from "@/components/access/Access";

export const metadata = { title: "Issuer details: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function OfferIssuerPage() {
  const issuer = await getOfferIssuer();
  const init = Object.fromEntries(Object.entries(issuer).map(([key, v]) => [key, v ?? ""])) as Record<keyof typeof issuer, string>;
  return (
    <div className={`mount ${s.stack}`}>
      <PageHeader
        title="Issuer details"
        help="These details appear on every offer. Company details go on the document only when filled in."
      />
      <section className={k.card}>
        <SettingsGate><OfferIssuerForm initial={init} /></SettingsGate>
      </section>
    </div>
  );
}
