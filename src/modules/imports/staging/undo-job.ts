import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";

let shutdownRequested = false;

export function requestUndoShutdown() {
  shutdownRequested = true;
}

export type UndoResult = {
  softDeleted: number;
  reverted: number;
  skippedFields: { prospectId: string; field: string }[];
  emailsRemoved: number;
};

export async function runUndoImport(
  importId: string,
): Promise<UndoResult> {
  shutdownRequested = false;
  const result: UndoResult = {
    softDeleted: 0,
    reverted: 0,
    skippedFields: [],
    emailsRemoved: 0,
  };

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp || imp.status !== "COMPLETED") {
    return result;
  }

  if (imp.type === "ORGANIZATIONS") {
    const { runUndoOrgImport } = await import(
      "@/modules/imports/org-import/undo-org-job"
    );
    await runUndoOrgImport(importId);
    return result;
  }

  await prisma.import.update({
    where: { id: importId },
    data: { status: "IMPORTING", currentStage: "undo" },
  });

  const created = await prisma.prospect.updateMany({
    where: { importId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  result.softDeleted = created.count;

  const audits = await prisma.auditLog.findMany({
    where: { importId, action: "IMPORT_UPDATE" },
    orderBy: { createdAt: "desc" },
  });

  for (const audit of audits) {
    if (shutdownRequested) break;
    const oldValues = audit.oldValues as Record<string, unknown>;
    const prospect = await prisma.prospect.findUnique({
      where: { id: audit.entityId },
    });
    if (!prospect || prospect.deletedAt) continue;
    const expectedAfter = (audit.newValues as { version?: number }).version;
    if (expectedAfter != null && prospect.version !== expectedAfter) {
      for (const key of Object.keys(oldValues)) {
        if (key === "version") continue;
        result.skippedFields.push({
          prospectId: prospect.id,
          field: key,
        });
      }
      continue;
    }

    const data: Prisma.ProspectUpdateInput = { version: { decrement: 1 } };
    for (const [key, val] of Object.entries(oldValues)) {
      if (key === "version") continue;
      (data as Record<string, unknown>)[key] = val;
    }
    await prisma.prospect.update({
      where: { id: prospect.id },
      data,
    });
    result.reverted++;
  }

  const emails = await prisma.prospectEmail.deleteMany({
    where: { importId },
  });
  result.emailsRemoved = emails.count;

  await prisma.import.update({
    where: { id: importId },
    data: { status: "ROLLED_BACK", currentStage: "rolled_back" },
  });

  return result;
}