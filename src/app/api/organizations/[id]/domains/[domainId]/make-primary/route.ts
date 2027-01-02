import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { syncOrganizationDomainMirror } from "@/modules/organizations/domain-service";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ id: string; domainId: string }> };

export async function POST(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_MANAGE_DOMAINS);
  if (auth.response) return auth.response;
  const { id, domainId } = await params;

  const row = await prisma.organizationDomain.findFirst({
    where: { id: domainId, organizationId: id },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.organizationDomain.updateMany({
      where: { organizationId: id },
      data: { isPrimary: false, manualPrimary: false },
    });
    await tx.organizationDomain.update({
      where: { id: domainId },
      data: { isPrimary: true, manualPrimary: true, isCurrent: true, type: "PRIMARY_EMAIL" },
    });
    await syncOrganizationDomainMirror(tx, id);
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.id,
      entityType: "Organization",
      entityId: id,
      action: "DOMAIN_PRIMARY",
      oldValues: {},
      newValues: { domain: row.domain },
    },
  });

  return NextResponse.json({ ok: true });
}