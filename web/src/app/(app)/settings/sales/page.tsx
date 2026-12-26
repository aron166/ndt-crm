// The rules this business sells by, and the fields it added for itself.
import { SettingsFields, SettingsNote } from "@/components/access/Access";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { currentTenantId } from "@/lib/access/current";
import { ownFields, salesRules } from "@/lib/sales-setup";
import { OwnFieldsForm } from "./OwnFieldsForm";
import { SalesRulesForm } from "./SalesRulesForm";

export const metadata = { title: "Rules and fields" };
export const dynamic = "force-dynamic";

export default async function SalesSetupPage() {
  const tenantId = await currentTenantId();
  const [rules, fields] = await Promise.all([salesRules(tenantId), ownFields(tenantId)]);
  return (
    <>
      <PageHeader at="/settings/sales" />
      <Sheet narrow>
        <SettingsNote />
        <SettingsFields>
          <SalesRulesForm initial={rules} />
          <OwnFieldsForm on="opportunity" title="Your fields on an opportunity" fields={fields.opportunity} />
          <OwnFieldsForm on="company" title="Your fields on a company" fields={fields.company} />
        </SettingsFields>
      </Sheet>
    </>
  );
}
