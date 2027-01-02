import { CampaignsPanel } from "@/components/campaigns/campaigns-panel";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Campaigns") };

export default async function CampaignsPage() {
  await requirePermission(PERMISSIONS.CAMPAIGNS_VIEW);
  return <CampaignsPanel />;
}