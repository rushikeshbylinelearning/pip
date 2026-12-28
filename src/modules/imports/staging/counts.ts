import { prisma } from "@/lib/db";
import type { ImportStagingRowStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";

export async function refreshImportStagingCounts(importId: string): Promise<void> {
  const grouped = await prisma.importStagingRow.groupBy({
    by: ["status"],
    where: { importId },
    _count: { _all: true },
  });

  const map = new Map<ImportStagingRowStatus, number>();
  for (const g of grouped) {
    map.set(g.status, g._count._all);
  }

  const withConflicts = await prisma.importStagingRow.count({
    where: {
      importId,
      status: "MATCH_EXISTING",
      conflicts: { not: Prisma.DbNull },
    },
  });

  const mergeOnly = (map.get("MATCH_EXISTING") ?? 0) - withConflicts;
  const withWarnings = await prisma.importStagingRow.count({
    where: {
      importId,
      status: { notIn: ["SKIPPED", "ERROR"] },
      errors: { not: Prisma.DbNull },
    },
  });

  await prisma.import.update({
    where: { id: importId },
    data: {
      newCount: map.get("NEW") ?? 0,
      mergeCount: Math.max(0, mergeOnly),
      conflictCount: withConflicts,
      duplicateInFileCount: map.get("DUPLICATE_IN_IMPORT") ?? 0,
      possibleDuplicateCount: map.get("POSSIBLE_DUPLICATE") ?? 0,
      skippedCount: map.get("SKIPPED") ?? 0,
      errorCount: map.get("ERROR") ?? 0,
      totalRows: Array.from(map.values()).reduce((a, b) => a + b, 0),
    },
  });

}