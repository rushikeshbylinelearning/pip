import { prisma } from "@/lib/db";
import {
  recordProspectEmailDomainEvidence,
} from "@/modules/organizations/domain-service";
import { registerProspectIdentifiersFromRow } from "@/modules/prospects/identifiers";
import { pickEmailFromRawRecord } from "./email-from-raw";

export type BackfillImportEmailsResult = {
  scanned: number;
  created: number;
  skippedHasPrimary: number;
  skippedNoEmail: number;
};

export async function backfillImportEmails(
  importId: string,
): Promise<BackfillImportEmailsResult> {
  const prospects = await prisma.prospect.findMany({
    where: { importId, deletedAt: null },
    select: {
      id: true,
      organizationId: true,
      raw: true,
      emails: { where: { isPrimary: true }, select: { id: true } },
    },
  });

  const result: BackfillImportEmailsResult = {
    scanned: prospects.length,
    created: 0,
    skippedHasPrimary: 0,
    skippedNoEmail: 0,
  };

  for (const prospect of prospects) {
    if (prospect.emails.length) {
      result.skippedHasPrimary++;
      continue;
    }
    const email = pickEmailFromRawRecord(prospect.raw as Record<string, unknown>);
    if (!email) {
      result.skippedNoEmail++;
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const emailRow = await tx.prospectEmail.create({
        data: {
          prospectId: prospect.id,
          email,
          normalizedEmail: email.toLowerCase(),
          status: "UNVERIFIED",
          source: "IMPORTED",
          provenance: "IMPORTED",
          isPrimary: true,
          importId,
        },
      });
      if (prospect.organizationId) {
        await recordProspectEmailDomainEvidence(tx, {
          organizationId: prospect.organizationId,
          prospectEmailId: emailRow.id,
          email,
          importId,
        });
      }
      await registerProspectIdentifiersFromRow(tx, prospect.id, {
        email,
        source: `import:${importId}:email-backfill`,
      });
    });
    result.created++;
  }

  return result;
}