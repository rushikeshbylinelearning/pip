import { OrganizationsPanel } from "@/components/organizations/organizations-panel";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { sessionCan } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Organizations") };

export default async function OrganizationsPage() {
  const user = await requirePermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  return (
    <OrganizationsPanel
      isAdmin={sessionCan(user, PERMISSIONS.ORGANIZATIONS_EDIT)}
    />
  );
}