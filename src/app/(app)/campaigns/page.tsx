import { CampaignsPanel } from "@/components/campaigns/campaigns-panel";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Campaigns") };

export default function CampaignsPage() {
  return <CampaignsPanel />;
}