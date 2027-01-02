import { OrganizationDetail } from "@/components/organizations/organization-detail";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const org = await prisma.organization.findUnique({
    where: { id },
    select: { name: true },
  });
  return { title: pageTitle(org?.name ?? "Organization") };
}

export default async function OrganizationDetailPage({ params }: PageProps) {
  await requirePermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  const { id } = await params;
  return <OrganizationDetail orgId={id} />;
}