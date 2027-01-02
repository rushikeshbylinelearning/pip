import { ProspectsGrid } from "@/components/prospects/prospects-grid";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: { name: true },
  });
  return { title: pageTitle(campaign?.name ?? "Campaign") };
}

export default async function CampaignProspectsPage({
  params,
  searchParams,
}: PageProps) {
  const user = await requirePermission(PERMISSIONS.CAMPAIGNS_VIEW);
  const { id } = await params;
  const sp = await searchParams;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: { id: true, name: true, active: true },
  });
  if (!campaign) notFound();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Suspense fallback={<div className="text-table text-muted-foreground">Loading…</div>}>
        <ProspectsGrid
          fixedCampaignId={campaign.id}
          currentUserId={user.id}
          initialProspectId={sp.p}
          campaignName={campaign.name}
          campaignActive={campaign.active}
        />
      </Suspense>
    </div>
  );
}