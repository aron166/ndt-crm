import { getCostRates } from "@/app/actions/cost-rates";
import { PageHeader } from "@/components/astryx/PageHeader";
import { RateCardClient } from "./RateCardClient";
import { SettingsGate } from "@/components/access/Access";

export const metadata = { title: "Rates: Helm CRM" };

export default async function RateCardPage() {
  const rates = await getCostRates();
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Rates"
        help="Default unit and unit price per cost code. A new task cost line is filled in from these: you can override them per task."
      />
      <SettingsGate><RateCardClient initialRates={rates} /></SettingsGate>
    </div>
  );
}
