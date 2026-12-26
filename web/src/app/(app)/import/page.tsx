import { ImportWizard } from "./ImportWizard";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";

export const metadata = { title: "Import: Helm CRM" };

export default function ImportPage() {
  return (
    <>
      <PageHeader at="/import" />
      <Sheet narrow><ImportWizard /></Sheet>
    </>
  );
}
