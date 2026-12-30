import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { refreshImportStagingCounts } from "@/modules/imports/staging/counts";
import { iterateImportMappedRows } from "@/modules/imports/staging/stream-rows";
import type { StagingCheckpoint } from "@/modules/imports/staging/types";
import { runOrgStagingDedup } from "./dedup-org";
import {
  applyOrgMappingToRow,
  buildNormalizedOrgRow,
} from "./normalize-org-row";

const BATCH_SIZE = 5000;

let shutdownRequested = false;

export function requestValidateOrgShutdown() {
  shutdownRequested = true;
}

export async function runValidateOrgImport(importId: string): Promise<void> {
  shutdownRequested = false;

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp || imp.status !== "VALIDATING") return;

  const checkpoint = imp.checkpoint as StagingCheckpoint | null;
  const resume =
    checkpoint && checkpoint.phase === "stage" ? checkpoint : null;

  if (!resume) {
    await prisma.importStagingRow.deleteMany({ where: { importId } });
  }

  let processed = resume
    ? await prisma.importStagingRow.count({ where: { importId } })
    : 0;
  let batch: Prisma.ImportStagingRowCreateManyInput[] = [];
  let lastCheckpoint: StagingCheckpoint | null = resume;

  const flush = async (forceCheckpoint?: StagingCheckpoint) => {
    if (!batch.length) return;
    await prisma.importStagingRow.createMany({ data: batch });
    batch = [];
    if (forceCheckpoint) {
      lastCheckpoint = forceCheckpoint;
      const stageCp =
        forceCheckpoint.phase === "stage" ? forceCheckpoint : null;
      await prisma.import.update({
        where: { id: importId },
        data: {
          checkpoint: forceCheckpoint as object,
          processedRows: processed,
          currentStage: stageCp
            ? `validate:${stageCp.sheetName}`
            : "validate",
        },
      });
    }
  };

  for await (const row of iterateImportMappedRows(importId, resume)) {
    if (shutdownRequested) {
      if (batch.length) await flush(lastCheckpoint ?? undefined);
      await prisma.import.update({
        where: { id: importId },
        data: {
          checkpoint: (lastCheckpoint ?? {
            phase: "stage",
            fileId: row.fileId,
            sheetName: row.sheetName,
            rowNumber: row.rowNumber,
          }) as object,
          processedRows: processed,
        },
      });
      return;
    }

    const raw = applyOrgMappingToRow(row.headers, row.cells, row.mapping);
    const built = buildNormalizedOrgRow(raw);
    const warnings = built.normalized.warnings;
    const errors =
      built.errors.length > 0
        ? built.errors
        : warnings.length
          ? warnings
          : undefined;

    batch.push({
      importId,
      fileId: row.fileId,
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      raw: raw as object,
      normalized: built.normalized as object,
      status: built.status,
      errors: errors as object | undefined,
      normOrgKey: built.normOrgKey,
      normDomainKey: built.normDomainKey,
    });
    processed++;

    if (batch.length >= BATCH_SIZE) {
      const cp: StagingCheckpoint = {
        phase: "stage",
        fileId: row.fileId,
        sheetName: row.sheetName,
        rowNumber: row.rowNumber,
      };
      await flush(cp);
    }
  }

  await flush(
    lastCheckpoint ?? {
      phase: "stage",
      fileId: "",
      sheetName: "",
      rowNumber: 0,
    },
  );

  await runOrgStagingDedup(importId);
  await refreshImportStagingCounts(importId);

  const totalRows = await prisma.importStagingRow.count({
    where: { importId, status: { not: "DUPLICATE_IN_IMPORT" } },
  });

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "REVIEW",
      currentStage: "review",
      stageStartedAt: new Date(),
      checkpoint: Prisma.DbNull,
      processedRows: processed,
      totalRows,
    },
  });
}