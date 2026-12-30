import { prisma } from "@/lib/db";
import {
  JOB_ANALYZE_IMPORT,
  JOB_COMMIT_IMPORT,
  JOB_UNDO_IMPORT,
  JOB_UNDO_IMPORT_FILE,
  JOB_VALIDATE_IMPORT,
  enqueue,
} from "@/lib/queue";
import { runCommitImport } from "@/modules/imports/staging/commit-job";
import { runValidateImport } from "@/modules/imports/staging/validate-job";
import {
  ImportFileStatus,
  type ImportStatus,
  type ImportType,
  Prisma,
} from "@prisma/client";
import {
  IMPORT_BATCH_MAX_FILES,
  IMPORT_BATCH_MAX_TOTAL_BYTES,
} from "@/modules/imports/batch-limits";

export async function listImports(type?: ImportType) {
  return prisma.import.findMany({
    where: type ? { type } : undefined,
    orderBy: { createdAt: "desc" },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      files: { include: { sheets: true } },
    },
  });
}

export async function getImportById(id: string) {
  return prisma.import.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      files: { include: { sheets: true }, orderBy: { createdAt: "asc" } },
    },
  });
}

export async function getRunningImport() {
  return prisma.import.findFirst({
    where: { status: { in: ["ANALYZING", "VALIDATING", "IMPORTING"] } },
    orderBy: { updatedAt: "desc" },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      files: { include: { sheets: true } },
    },
  });
}

export async function createImport(
  createdById: string,
  name?: string,
  type: ImportType = "PROSPECTS",
) {
  const prefix =
    type === "ORGANIZATIONS"
      ? "Organizations import"
      : type === "BOUNCES"
        ? "Bounce import"
        : "Import";
  const label =
    name?.trim() ||
    `${prefix} ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
  return prisma.import.create({
    data: {
      name: label,
      type,
      createdById,
      status: "UPLOADING",
      currentStage: "upload",
      stageStartedAt: new Date(),
      orgImportOptions:
        type === "ORGANIZATIONS"
          ? { linkProspectsByDomain: true, relearnPatterns: true }
          : undefined,
    },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
      files: { include: { sheets: true } },
    },
  });
}

export async function findPriorSuccessfulImportBySha256(sha256: string) {
  return prisma.importFile.findFirst({
    where: {
      sha256,
      status: "ANALYZED",
      import: { status: "COMPLETED" },
    },
    include: { import: { select: { id: true, name: true, completedAt: true } } },
  });
}

export async function updateImportCheckpoint(
  importId: string,
  data: Prisma.ImportUpdateInput,
) {
  return prisma.import.update({ where: { id: importId }, data });
}

export function importCanAcceptFiles(status: ImportStatus): boolean {
  return status === "UPLOADING" || status === "MAPPING";
}

export async function assertBatchFileLimits(
  importId: string,
  addedBytes: bigint,
): Promise<void> {
  const files = await prisma.importFile.findMany({ where: { importId } });
  if (files.length >= IMPORT_BATCH_MAX_FILES) {
    throw new Error(`Maximum ${IMPORT_BATCH_MAX_FILES} files per import`);
  }
  let total = addedBytes;
  for (const f of files) {
    total += f.sizeBytes;
  }
  if (total > BigInt(IMPORT_BATCH_MAX_TOTAL_BYTES)) {
    throw new Error("Total batch size exceeds 10GB limit");
  }
}

export async function countReadyFiles(importId: string): Promise<number> {
  const files = await prisma.importFile.findMany({
    where: {
      importId,
      status: ImportFileStatus.ANALYZED,
      extractedFromZip: false,
    },
    select: { originalName: true, sheets: { select: { id: true } } },
  });
  return files.filter(
    (f) =>
      !f.originalName.toLowerCase().endsWith(".zip") && f.sheets.length > 0,
  ).length;
}

export async function allIncludedSheetsReady(importId: string): Promise<boolean> {
  const sheets = await prisma.importSheet.findMany({
    where: { included: true, file: { importId } },
    include: { file: true },
  });
  if (!sheets.length) return false;
  return sheets.every((s) => s.file.status === ImportFileStatus.ANALYZED);
}

export async function startMappingPhase(importId: string) {
  const ready = await countReadyFiles(importId);
  if (ready < 1) {
    throw new Error("At least one file must be analyzed before mapping");
  }
  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "MAPPING",
      currentStage: "mapping",
      stageStartedAt: new Date(),
    },
  });
}

export async function startAnalyzeJob(importId: string) {
  const files = await prisma.importFile.findMany({ where: { importId } });
  const pending = files.some(
    (f) =>
      f.status !== "UPLOADED" &&
      f.status !== "ANALYZED" &&
      !f.extractedFromZip,
  );
  if (pending) {
    throw new Error("All files must finish uploading before analysis");
  }

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "ANALYZING",
      currentStage: "analyze",
      stageStartedAt: new Date(),
      processedRows: 0,
      checkpoint: { phase: "analyze", fileIndex: 0, sheetIndex: 0 },
    },
  });

  await enqueue(
    JOB_ANALYZE_IMPORT,
    { importId },
    { singletonKey: `analyze-${importId}` },
  );
}

export async function validateImportMappings(importId: string) {
  const imp = await prisma.import.findUnique({
    where: { id: importId },
    include: { files: { include: { sheets: true } } },
  });
  if (!imp) throw new Error("Import not found");

  const sheetsReady = await allIncludedSheetsReady(importId);
  if (!sheetsReady) {
    throw new Error("All included files must finish analysis before validation");
  }

  const { validateSheetMapping } = await import("@/modules/prospects/import");
  const { validateOrgSheetMapping } = await import(
    "@/modules/imports/org-import/mapping"
  );
  const isOrgImport = imp.type === "ORGANIZATIONS";
  for (const file of imp.files) {
    for (const sheet of file.sheets) {
      if (!sheet.included) continue;
      const mapping = (sheet.mapping ?? {}) as Record<
        string,
        import("@/modules/prospects/import").MappingChoice
      >;
      const result = isOrgImport
        ? validateOrgSheetMapping(mapping)
        : validateSheetMapping(mapping);
      if (!result.ok) {
        throw new Error(`Sheet "${sheet.sheetName}": ${result.message}`);
      }
    }
  }
}

/** Same as the validate worker job, without enqueue (CLI / folder import). */
export async function prepareAndRunValidateImport(
  importId: string,
): Promise<void> {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) throw new Error("Import not found");

  const resume =
    imp.status === "VALIDATING" &&
    !!imp.checkpoint &&
    (imp.checkpoint as { phase?: string }).phase === "stage";

  if (!resume) {
    await validateImportMappings(importId);
    await prisma.importStagingRow.deleteMany({ where: { importId } });
    await prisma.import.update({
      where: { id: importId },
      data: {
        status: "VALIDATING",
        currentStage: "validate",
        stageStartedAt: new Date(),
        processedRows: 0,
        checkpoint: {
          phase: "stage",
          fileId: "",
          sheetName: "",
          rowNumber: 0,
        } as object,
        newCount: 0,
        mergeCount: 0,
        conflictCount: 0,
        errorCount: 0,
        duplicateInFileCount: 0,
        skippedCount: 0,
      },
    });
  } else {
    await prisma.import.update({
      where: { id: importId },
      data: {
        status: "VALIDATING",
        currentStage: "validate",
      },
    });
  }

  await runValidateImport(importId);
}

/** Same as the commit worker job, without enqueue (CLI / folder import). */
export async function prepareAndRunCommitImport(
  importId: string,
): Promise<void> {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) throw new Error("Import not found");
  if (
    imp.status !== "REVIEW" &&
    imp.status !== "IMPORTING" &&
    imp.status !== "PAUSED"
  ) {
    throw new Error(`Import must be in review or importing (got ${imp.status})`);
  }

  const commitable = ["NEW", "MATCH_EXISTING", "POSSIBLE_DUPLICATE"] as const;
  const pending = await prisma.importStagingRow.count({
    where: {
      importId,
      committed: false,
      status: { in: [...commitable] },
    },
  });
  const alreadyCommitted = await prisma.importStagingRow.count({
    where: {
      importId,
      committed: true,
      status: { in: [...commitable] },
    },
  });
  const importTotal = pending + alreadyCommitted;

  if (imp.status === "REVIEW") {
    await prisma.import.update({
      where: { id: importId },
      data: {
        status: "IMPORTING",
        currentStage: "importing",
        stageStartedAt: new Date(),
        processedRows: alreadyCommitted,
        totalRows: importTotal || pending || imp.totalRows,
      },
    });
  }

  await runCommitImport(importId);
}

export async function startValidateJob(importId: string) {
  await validateImportMappings(importId);

  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) throw new Error("Import not found");

  const resume =
    imp.status === "VALIDATING" &&
    !!imp.checkpoint &&
    (imp.checkpoint as { phase?: string }).phase === "stage";

  if (!resume) {
    await prisma.importStagingRow.deleteMany({ where: { importId } });
  }

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "VALIDATING",
      currentStage: "validate",
      stageStartedAt: new Date(),
      processedRows: resume ? imp.processedRows : 0,
      checkpoint: resume
        ? (imp.checkpoint as object)
        : ({ phase: "stage", fileId: "", sheetName: "", rowNumber: 0 } as object),
      ...(resume
        ? {}
        : {
            newCount: 0,
            mergeCount: 0,
            conflictCount: 0,
            errorCount: 0,
            duplicateInFileCount: 0,
            skippedCount: 0,
          }),
    },
  });

  await enqueue(
    JOB_VALIDATE_IMPORT,
    { importId },
    { singletonKey: `validate-${importId}` },
  );
}

export async function startCommitJob(importId: string) {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp) throw new Error("Import not found");
  if (imp.status !== "REVIEW" && imp.status !== "PAUSED") {
    throw new Error("Import must be in review before commit");
  }

  const commitable = ["NEW", "MATCH_EXISTING"] as const;
  const pending = await prisma.importStagingRow.count({
    where: {
      importId,
      committed: false,
      status: { in: [...commitable] },
    },
  });
  const alreadyCommitted = await prisma.importStagingRow.count({
    where: {
      importId,
      committed: true,
      status: { in: [...commitable] },
    },
  });
  const importTotal = pending + alreadyCommitted;

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "IMPORTING",
      currentStage: "importing",
      stageStartedAt: new Date(),
      processedRows: alreadyCommitted,
      totalRows: importTotal || pending || imp.totalRows,
    },
  });

  await enqueue(
    JOB_COMMIT_IMPORT,
    { importId },
    { singletonKey: `commit-${importId}` },
  );
}

export async function pauseImport(importId: string) {
  await prisma.import.updateMany({
    where: { id: importId, status: "IMPORTING" },
    data: { status: "PAUSED" },
  });
}

export async function resumeImport(importId: string) {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  if (!imp || imp.status !== "PAUSED") return;
  await startCommitJob(importId);
}

export async function cancelImport(importId: string) {
  await prisma.import.updateMany({
    where: { id: importId, status: { in: ["IMPORTING", "PAUSED"] } },
    data: { status: "CANCELLED", currentStage: "cancelled" },
  });
}

export async function startUndoFileJob(importId: string, fileId: string) {
  await enqueue(
    JOB_UNDO_IMPORT_FILE,
    { importId, fileId },
    { singletonKey: `undo-file-${fileId}` },
  );
}

export async function startUndoJob(importId: string) {
  await prisma.import.update({
    where: { id: importId },
    data: { currentStage: "undo" },
  });
  await enqueue(
    JOB_UNDO_IMPORT,
    { importId },
    { singletonKey: `undo-${importId}` },
  );
}

export function isJobActiveStatus(status: ImportStatus): boolean {
  return (
    status === "ANALYZING" ||
    status === "VALIDATING" ||
    status === "IMPORTING" ||
    status === "UPLOADING"
  );
}