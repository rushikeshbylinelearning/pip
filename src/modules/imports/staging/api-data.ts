import { prisma } from "@/lib/db";
import type { ImportStagingRowStatus } from "@prisma/client";
import { Prisma } from "@prisma/client";

export type StagingSummary = {
  new: number;
  merge: number;
  conflicts: number;
  duplicatesInFile: number;
  possibleDuplicates: number;
  skipped: number;
  warnings: number;
  total: number;
};

export async function getStagingSummary(importId: string): Promise<StagingSummary> {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) {
    return {
      new: 0,
      merge: 0,
      conflicts: 0,
      duplicatesInFile: 0,
      possibleDuplicates: 0,
      skipped: 0,
      warnings: 0,
      total: 0,
    };
  }

  const warnings = await prisma.importStagingRow.count({
    where: {
      importId,
      status: { notIn: ["SKIPPED", "ERROR"] },
      errors: { not: Prisma.DbNull },
    },
  });

  return {
    new: imp.newCount,
    merge: imp.mergeCount,
    conflicts: imp.conflictCount,
    duplicatesInFile: imp.duplicateInFileCount,
    possibleDuplicates: imp.possibleDuplicateCount,
    skipped: imp.skippedCount,
    warnings,
    total: imp.totalRows,
  };
}

export type StagingListFilter =
  | "NEW"
  | "MERGE"
  | "CONFLICT"
  | "DUPLICATE_IN_IMPORT"
  | "POSSIBLE_DUPLICATE"
  | "SKIPPED"
  | "WARNING";

function statusWhere(
  filter: StagingListFilter,
): Prisma.ImportStagingRowWhereInput {
  switch (filter) {
    case "NEW":
      return { status: "NEW" };
    case "MERGE":
      return {
        OR: [
          { status: "MATCH_EXISTING", conflicts: { equals: Prisma.DbNull } },
          { status: "MATCH_EXISTING", conflicts: { equals: Prisma.JsonNull } },
        ],
      };
    case "CONFLICT":
      return {
        OR: [
          { status: "CONFLICT" },
          { status: "MATCH_EXISTING", conflicts: { not: Prisma.DbNull } },
        ],
      };
    case "DUPLICATE_IN_IMPORT":
      return { status: "DUPLICATE_IN_IMPORT" };
    case "POSSIBLE_DUPLICATE":
      return { status: "POSSIBLE_DUPLICATE" };
    case "SKIPPED":
      return { status: "SKIPPED" };
    case "WARNING":
      return {
        status: { notIn: ["SKIPPED", "ERROR"] },
        errors: { not: Prisma.DbNull },
      };
    default:
      return {};
  }
}

export async function listStagingRows(
  importId: string,
  filter: StagingListFilter,
  page: number,
  pageSize = 100,
) {
  const where: Prisma.ImportStagingRowWhereInput = {
    importId,
    ...statusWhere(filter),
  };
  const [total, rows] = await Promise.all([
    prisma.importStagingRow.count({ where }),
    prisma.importStagingRow.findMany({
      where,
      orderBy: [{ fileId: "asc" }, { rowNumber: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const fileIds = [...new Set(rows.map((r) => r.fileId))];
  const files = await prisma.importFile.findMany({
    where: { id: { in: fileIds } },
    select: { id: true, originalName: true },
  });
  const fileName = new Map(files.map((f) => [f.id, f.originalName]));

  return {
    total,
    page,
    pageSize,
    rows: rows.map((r) => ({
      id: r.id.toString(),
      fileName: fileName.get(r.fileId) ?? "",
      sheetName: r.sheetName,
      rowNumber: r.rowNumber,
      status: r.status as ImportStagingRowStatus,
      normalized: r.normalized,
      errors: r.errors,
      conflicts: r.conflicts,
      resolution: r.resolution,
      matchProspectId: r.matchProspectId,
    })),
  };
}