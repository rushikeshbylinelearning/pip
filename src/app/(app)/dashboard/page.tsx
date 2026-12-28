import { DashboardPanel } from "@/components/dashboard/dashboard-panel";
import { requireUser } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Dashboard") };

export default async function DashboardPage() {
  const user = await requireUser();
  return <DashboardPanel userName={user.name} />;
}