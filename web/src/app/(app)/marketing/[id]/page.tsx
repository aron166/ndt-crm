import { notFound } from "next/navigation";
import { listOutreachCampaignKeys } from "@/app/actions/content";
import { RefreshOnFocus } from "@/components/RefreshOnFocus";
import { currentTenantId } from "@/lib/access/current";
import { getActor } from "@/lib/actor";
import { getReviewPage } from "@/lib/content/queries";
import { signedViewUrls } from "@/lib/content/storage";
import { db } from "@/lib/db";
import { ReviewClient } from "./ReviewClient";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ verdict?: string }> };

export async function generateMetadata({ params }: Props) {
  const [tenantId, { id }] = await Promise.all([currentTenantId(), params]);
  const item = /^\d+$/.test(id) ? await db.contentItem.findFirst({ where: { id: Number(id), tenantId }, select: { title: true } }) : null;
  return { title: item?.title ?? "Content" };
}

export default async function ContentReviewPage({ params, searchParams }: Props) {
  const tenantId = await currentTenantId();
  const [{ id }, { verdict }] = await Promise.all([params, searchParams]);
  if (!/^\d+$/.test(id)) notFound();
  const { userId } = await getActor(tenantId);
  const data = await getReviewPage(tenantId, Number(id), userId ?? -1);
  if (!data) notFound();

  const paths = data.versions.flatMap((v) => v.assets.map((a) => a.storagePath).filter((p): p is string => Boolean(p)));
  const [signedUrls, outreachCampaigns] = await Promise.all([
    signedViewUrls(paths),
    data.item.category === "email" ? listOutreachCampaignKeys() : [], // only an email fills a campaign step
  ]);
  return (
    <>
      <RefreshOnFocus />
      {/* No key by version: one that comes in while somebody is writing must not take the text away. */}
      <ReviewClient key={data.item.id} data={data} userId={userId} signedUrls={signedUrls} outreachCampaigns={outreachCampaigns} sendBack={verdict === "changes"} />
    </>
  );
}
