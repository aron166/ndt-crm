// Issuer details: the issuer printed on every offer.
import { getOfferIssuer } from "@/app/actions/offer-issuer";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { OfferIssuerForm } from "./OfferIssuerForm";
import { SettingsGate } from "@/components/access/Access";

export const metadata = { title: "Issuer" };
export const dynamic = "force-dynamic";

export default async function OfferIssuerPage() {
  const issuer = await getOfferIssuer();
  const init = Object.fromEntries(Object.entries(issuer).map(([key, v]) => [key, v ?? ""])) as Record<keyof typeof issuer, string>;
  return (
    <>
      <PageHeader at="/settings/issuer" />
      <Sheet narrow><SettingsGate><OfferIssuerForm initial={init} /></SettingsGate></Sheet>
    </>
  );
}
