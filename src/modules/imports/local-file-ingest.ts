import { copyFile, stat } from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/db";
import { assembledFilePath, ensureDir } from "@/lib/storage";
import { ImportFileStatus } from "@prisma/client";

import {
  extnameLower,
  validateFileRegistration,
} from "@/modules/imports/files";
import {
  hashFileSha256,
  validateAssembledFile,
} from "@/modules/imports/file-security";

export type IngestLocalFileResult =
  | { ok: true; fileId: string; sha256: string; duplicateInImport: false }
  | { ok: false; reason: "duplicate_in_import"; sha256: string; existingFileId: string };

/**
 * Copy a local file into import storage and mark it UPLOADED (same checks as web complete).
 */
export async function ingestLocalImportFile(input: {
  importId: string;
  absoluteSourcePath: string;
  originalName: string;
}): Promise<IngestLocalFileResult> {
  const st = await stat(input.absoluteSourcePath);
  if (!st.isFile()) {
    throw new Error(`Not a file: ${input.absoluteSourcePath}`);
  }

  const sizeBytes = BigInt(st.size);
  const check = validateFileRegistration(input.originalName, sizeBytes);
  if (!check.ok) {
    throw new Error(`${input.originalName}: ${check.message}`);
  }

  const file = await prisma.importFile.create({
    data: {
      importId: input.importId,
      originalName: input.originalName,
      sizeBytes,
      totalChunks: 1,
      receivedChunks: [0],
      status: ImportFileStatus.SCANNING,
      lastModifiedMs: BigInt(Math.trunc(st.mtimeMs)),
    },
  });

  const finalPath = assembledFilePath(input.importId, file.id);
  await ensureDir(path.dirname(finalPath));
  await copyFile(input.absoluteSourcePath, finalPath);

  const sha256 = await hashFileSha256(finalPath);
  const sibling = await prisma.importFile.findFirst({
    where: {
      importId: input.importId,
      sha256,
      id: { not: file.id },
      status: { not: ImportFileStatus.FAILED },
    },
  });
  if (sibling) {
    await prisma.importFile.update({
      where: { id: file.id },
      data: {
        status: ImportFileStatus.FAILED,
        errorMessage: "Duplicate SHA-256 in this import",
        storedPath: finalPath,
        sha256,
      },
    });
    return {
      ok: false,
      reason: "duplicate_in_import",
      sha256,
      existingFileId: sibling.id,
    };
  }

  await validateAssembledFile(finalPath, input.originalName);

  await prisma.importFile.update({
    where: { id: file.id },
    data: {
      storedPath: finalPath,
      sha256,
      status: ImportFileStatus.UPLOADED,
    },
  });

  return { ok: true, fileId: file.id, sha256, duplicateInImport: false };
}

export function relativeImportFileName(
  rootFolder: string,
  absoluteFilePath: string,
): string {
  const rel = path.relative(rootFolder, absoluteFilePath);
  return rel.split(path.sep).join("/");
}

export function isSupportedDataFile(name: string): boolean {
  const ext = extnameLower(name);
  return ext === ".csv" || ext === ".xlsx" || ext === ".xls";
}