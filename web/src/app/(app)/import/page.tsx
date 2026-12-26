import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { ImportWizard } from "./ImportWizard";

export const metadata = { title: "Import" };

export default function ImportPage() {
  return (
    <>
      <PageHeader at="/import" />
      <Sheet narrow><ImportWizard /></Sheet>
    </>
  );
}
