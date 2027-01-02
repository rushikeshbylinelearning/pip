import { DashboardPanel } from "@/components/dashboard/dashboard-panel";
import { requirePermission, sessionCan } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Dashboard") };

export default async function DashboardPage() {
  const user = await requirePermission(PERMISSIONS.PROSPECTS_VIEW);
  return (
    <DashboardPanel
      userName={user.name}
      canImport={sessionCan(user, PERMISSIONS.IMPORTS_CREATE)}
      canViewImports={sessionCan(user, PERMISSIONS.IMPORTS_VIEW)}
    />
  );
}