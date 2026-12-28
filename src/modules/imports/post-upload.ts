import { prisma } from "@/lib/db";
import { enqueue, JOB_ANALYZE_IMPORT_FILE, JOB_EXTRACT_ZIP } from "@/lib/queue";
import { ImportFileStatus } from "@prisma/client";
import { extnameLower } from "./files";
import { findPriorSuccessfulImportBySha256 } from "./service";
import { validateAssembledFile } from "./file-security";

export async function processUploadedFile(
  importId: string,
  fileId: string,
  options?: { allowDuplicate?: boolean },
): Promise<{
  duplicateInBatch: boolean;
  duplicateWarning: { previousImportId: string; previousImportName: string } | null;
}> {
  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId },
  });
  if (!file?.storedPath) throw new Error("File not assembled");

  await prisma.importFile.update({
    where: { id: fileId },
    data: { status: ImportFileStatus.SCANNING },
  });

  const kind = await validateAssembledFile(file.storedPath, file.originalName);

  let duplicateInBatch = false;
  if (file.sha256) {
    const sibling = await prisma.importFile.findFirst({
      where: {
        importId,
        sha256: file.sha256,
        id: { not: fileId },
        status: { not: ImportFileStatus.FAILED },
      },
    });
    if (sibling) {
      duplicateInBatch = true;
      await prisma.importFile.update({
        where: { id: fileId },
        data: {
          status: ImportFileStatus.FAILED,
          errorMessage: "This file is already in this import",
        },
      });
      return { duplicateInBatch, duplicateWarning: null };
    }
  }

  let duplicateWarning: {
    previousImportId: string;
    previousImportName: string;
  } | null = null;
  if (file.sha256 && !options?.allowDuplicate) {
    const prior = await findPriorSuccessfulImportBySha256(file.sha256);
    if (prior && prior.importId !== importId) {
      duplicateWarning = {
        previousImportId: prior.import.id,
        previousImportName: prior.import.name,
      };
    }
  }

  const ext = extnameLower(file.originalName);
  if (kind === "zip" || ext === ".zip") {
    await prisma.importFile.update({
      where: { id: fileId },
      data: { status: ImportFileStatus.EXTRACTING },
    });
    await enqueue(
      JOB_EXTRACT_ZIP,
      { importId, fileId },
      { singletonKey: `extract-${fileId}` },
    );
    return { duplicateInBatch, duplicateWarning };
  }

  await prisma.importFile.update({
    where: { id: fileId },
    data: { status: ImportFileStatus.UPLOADED },
  });
  await enqueueAnalyzeFile(importId, fileId);
  return { duplicateInBatch, duplicateWarning };
}

export async function enqueueAnalyzeFile(importId: string, fileId: string) {
  await prisma.importFile.update({
    where: { id: fileId },
    data: { status: ImportFileStatus.ANALYZING },
  });
  await enqueue(
    JOB_ANALYZE_IMPORT_FILE,
    { importId, fileId },
    { singletonKey: `analyze-file-${fileId}` },
  );
}