import { notFound } from "next/navigation";
import { getActor } from "@/lib/actor";
import { getReviewPage } from "@/lib/content/queries";
import { signedViewUrls } from "@/lib/content/storage";
import { listOutreachCampaignKeys } from "@/app/actions/content";
import { ReviewClient } from "./ReviewClient";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { currentTenantId } from "@/lib/access/current";

export const dynamic = "force-dynamic";

export default async function ContentReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const itemId = parseInt(id, 10);

  const { userId } = await getActor(tenantId);
  const data = await getReviewPage(tenantId, itemId, userId ?? -1);
  if (!data) notFound();

  const paths = data.versions.flatMap((v) =>
    v.assets.map((a) => a.storagePath).filter((p): p is string => Boolean(p))
  );
  // Only email content ever gets a campaign slot: skip the extra query otherwise.
  const [signedUrls, outreachCampaigns] = await Promise.all([
    signedViewUrls(paths),
    data.item.category === "email" ? listOutreachCampaignKeys() : Promise.resolve([]),
  ]);

  return (
    <>
      <RefreshOnFocus />

      <ReviewClient
        key={data.item.currentVersionId ?? "none"}
        data={data}
        userId={userId}
        signedUrls={signedUrls}
        outreachCampaigns={outreachCampaigns}
      />
    </>
  );
}
