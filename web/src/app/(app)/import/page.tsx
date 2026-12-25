import { ImportWizard } from "./ImportWizard";
import { PageHeader } from "@/components/astryx/PageHeader";

export const metadata = { title: "Import: Helm CRM" };

export default function ImportPage() {
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Import"
        help="Upload companies or people from an Excel or CSV file. Existing records are matched by tax number and name, so no duplicates are made."
      />
      <ImportWizard />
    </div>
  );
}
