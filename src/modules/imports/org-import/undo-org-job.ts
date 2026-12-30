import { prisma } from "@/lib/db";

export async function runUndoOrgImport(importId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const linked = await tx.auditLog.findMany({
      where: { importId, action: "IMPORT_ORG_LINK" },
      select: { entityId: true, oldValues: true },
    });
    for (const row of linked) {
      const old = row.oldValues as { organizationId?: string | null };
      await tx.prospect.update({
        where: { id: row.entityId },
        data: { organizationId: old.organizationId ?? null },
      });
    }

    await tx.domainEvidence.deleteMany({ where: { importId } });
    await tx.organizationAlias.deleteMany({ where: { importId } });

    const orgs = await tx.organization.findMany({
      where: { importId },
      include: { _count: { select: { prospects: true } } },
    });
    for (const org of orgs) {
      if (org._count.prospects > 0) continue;
      await tx.organizationDomain.deleteMany({ where: { organizationId: org.id } });
      await tx.organization.delete({ where: { id: org.id } });
    }

    await tx.import.update({
      where: { id: importId },
      data: { status: "ROLLED_BACK", currentStage: "rolled_back" },
    });
  });
}