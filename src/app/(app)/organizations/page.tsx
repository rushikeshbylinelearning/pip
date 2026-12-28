import { OrganizationsPanel } from "@/components/organizations/organizations-panel";
import { requireUser } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Organizations") };

export default async function OrganizationsPage() {
  const user = await requireUser();
  return <OrganizationsPanel isAdmin={user.role === "ADMIN"} />;
}