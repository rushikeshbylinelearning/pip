import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import type { UndoResult } from "./undo-job";

export async function runUndoImportFile(
  importId: string,
  fileId: string,
): Promise<UndoResult> {
  const result: UndoResult = {
    softDeleted: 0,
    reverted: 0,
    skippedFields: [],
    emailsRemoved: 0,
  };

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp || imp.status !== "COMPLETED") return result;

  const stagingIds = await prisma.importStagingRow.findMany({
    where: { importId, fileId, committed: true },
    select: { matchProspectId: true, id: true },
  });
  const prospectIdsFromFile = new Set(
    stagingIds.map((r) => r.matchProspectId).filter(Boolean) as string[],
  );

  const createdByFile = await prisma.prospect.findMany({
    where: {
      importId,
      deletedAt: null,
      sourceFile: {
        in: await prisma.importFile
          .findUnique({ where: { id: fileId } })
          .then((f) => (f ? [f.originalName] : [])),
      },
    },
    select: { id: true },
  });

  for (const p of createdByFile) {
    await prisma.prospect.update({
      where: { id: p.id },
      data: { deletedAt: new Date() },
    });
    result.softDeleted++;
  }

  const audits = await prisma.auditLog.findMany({
    where: {
      importId,
      action: "IMPORT_UPDATE",
      entityId: { in: [...prospectIdsFromFile] },
    },
    orderBy: { createdAt: "desc" },
  });

  for (const audit of audits) {
    const oldValues = audit.oldValues as Record<string, unknown>;
    const prospect = await prisma.prospect.findUnique({
      where: { id: audit.entityId },
    });
    if (!prospect || prospect.deletedAt) continue;

    const data: Prisma.ProspectUpdateInput = { version: { decrement: 1 } };
    for (const [key, val] of Object.entries(oldValues)) {
      if (key === "version") continue;
      (data as Record<string, unknown>)[key] = val;
    }
    await prisma.prospect.update({ where: { id: prospect.id }, data });
    result.reverted++;
  }

  const emails = await prisma.prospectEmail.deleteMany({
    where: { importId, prospectId: { in: [...prospectIdsFromFile] } },
  });
  result.emailsRemoved = emails.count;

  await prisma.importStagingRow.updateMany({
    where: { importId, fileId },
    data: { committed: false },
  });

  return result;
}