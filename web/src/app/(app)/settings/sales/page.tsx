// The rules this business sells by, and the fields it added for itself.
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { SettingsFields, SettingsNote } from "@/components/access/Access";
import k from "@/components/astryx/page.module.css";
import { currentTenantId } from "@/lib/access/current";
import { ownFields, salesRules } from "@/lib/sales-setup";
import s from "../settings.module.css";
import { OwnFieldsForm } from "./OwnFieldsForm";
import { SalesRulesForm } from "./SalesRulesForm";

export const metadata = { title: "Rules and fields: Helm CRM" };
export const dynamic = "force-dynamic";

export default async function SalesSetupPage() {
  const tenantId = await currentTenantId();
  const [rules, fields] = await Promise.all([salesRules(tenantId), ownFields(tenantId)]);
  return (
    <>
      <PageHeader at="/settings/sales" />
      <Sheet pad>
      <div className={s.stack}>
      <SettingsNote />
      <SettingsFields>
        <div className={s.stack}>
          <section className={k.card}><SalesRulesForm initial={rules} /></section>
          <section className={k.card}><OwnFieldsForm on="opportunity" title="Your fields on an opportunity" fields={fields.opportunity} /></section>
          <section className={k.card}><OwnFieldsForm on="company" title="Your fields on a company" fields={fields.company} /></section>
        </div>
      </SettingsFields>
      </div>
      </Sheet>
    </>
  );
}
