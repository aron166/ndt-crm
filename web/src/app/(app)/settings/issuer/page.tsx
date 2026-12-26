// Issuer details: the issuer printed on every offer.
import { getOfferIssuer } from "@/app/actions/offer-issuer";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { currentTenantId } from "@/lib/access/current";
import { db } from "@/lib/db";
import { OfferIssuerForm } from "./OfferIssuerForm";
import { SettingsGate } from "@/components/access/Access";

export const metadata = { title: "Issuer" };
export const dynamic = "force-dynamic";

export default async function OfferIssuerPage() {
  const [issuer, tenant] = await Promise.all([getOfferIssuer(), currentTenantId().then((id) => db.tenant.findUnique({ where: { id }, select: { name: true } }))]);
  const init = Object.fromEntries(Object.entries(issuer).map(([key, v]) => [key, v ?? ""])) as Record<keyof typeof issuer, string>;
  return (
    <>
      <PageHeader at="/settings/issuer" />
      <Sheet narrow><SettingsGate><OfferIssuerForm business={tenant?.name ?? "-"} initial={init} /></SettingsGate></Sheet>
    </>
  );
}
