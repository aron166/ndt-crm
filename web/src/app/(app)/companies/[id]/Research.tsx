import { DossierTab } from "@/components/DossierTab";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Section } from "@/components/frame/Section";
import type { AttrRow } from "@/lib/companies/attributes";
import { CompanyMetadataTab } from "./CompanyMetadataTab";
import { profileOf, type CompanyData } from "./profile";

/** What was found out about the company, and the groups it is put in. */
export function Research({ company, attributes }: { company: CompanyData; attributes: AttrRow[] }) {
  const profile = profileOf(company), web = company.linkedinUrl;
  return (
    <>
      <Section title="Profile">
        <Facts>
          {profile.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}
          <Fact label="LinkedIn">{web && <a href={/^https?:/i.test(web) ? web : `https://${web}`} target="_blank" rel="noopener noreferrer">Open</a>}</Fact>
        </Facts>
        <CompanyMetadataTab company={company} attributes={attributes} />
      </Section>
      {(company.enrichment != null || company.closenessScore != null) && <DossierTab enrichment={company.enrichment} closenessScore={company.closenessScore ?? null} enrichmentUpdatedAt={company.enrichmentUpdatedAt ?? null} />}
    </>
  );
}
