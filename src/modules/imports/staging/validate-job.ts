import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { refreshImportStagingCounts } from "./counts";
import { computeMatchConflicts } from "./conflicts";
import { runStagingDedup } from "./dedup";
import {
  applyMappingToRow,
  buildNormalizedRow,
} from "./normalize-row";
import { applySheetRowOptions } from "./sheet-row-options";
import { iterateImportMappedRows } from "./stream-rows";
import type { StagingCheckpoint } from "./types";

const BATCH_SIZE = 5000;

let shutdownRequested = false;

export function requestValidateShutdown() {
  shutdownRequested = true;
}

export async function runValidateImport(importId: string): Promise<void> {
  shutdownRequested = false;

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) return;
  if (imp.status !== "VALIDATING") return;

  if (imp.type === "ORGANIZATIONS") {
    const { runValidateOrgImport } = await import(
      "@/modules/imports/org-import/validate-org-job"
    );
    await runValidateOrgImport(importId);
    return;
  }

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

  const customDefs = await prisma.customFieldDef.findMany({
    select: { key: true, type: true },
  });
  const customFieldTypes = Object.fromEntries(
    customDefs.map((d) => [d.key, d.type]),
  ) as Record<string, "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "URL">;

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

    const raw = applyMappingToRow(row.headers, row.cells, row.mapping);
    const built = buildNormalizedRow(raw, {
      mappingOptions: row.mappingOptions,
      customFieldTypes,
    });
    applySheetRowOptions(built.normalized, {
      fileName: row.fileName,
      sheetName: row.sheetName,
      mappingOptions: row.mappingOptions,
    });
    const errors = built.errors.length ? built.errors : undefined;

    batch.push({
      importId,
      fileId: row.fileId,
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      raw: raw as object,
      normalized: built.normalized as object,
      status: built.status,
      errors: errors as object | undefined,
      normEmail: built.normEmail,
      normLinkedin: built.normLinkedin,
      normOrgKey: built.normOrgKey,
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

    if (processed % 10000 === 0) {
      await prisma.import.update({
        where: { id: importId },
        data: { processedRows: processed },
      });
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

  await runStagingDedup(importId);
  await computeMatchConflicts(importId);
  await refreshImportStagingCounts(importId);

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "REVIEW",
      currentStage: "review",
      stageStartedAt: new Date(),
      checkpoint: Prisma.DbNull,
      processedRows: processed,
    },
  });
}