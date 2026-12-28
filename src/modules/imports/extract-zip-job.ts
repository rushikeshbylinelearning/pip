import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";

import { prisma } from "@/lib/db";
import { getStorageRoot, ensureDir } from "@/lib/storage";
import { ImportFileStatus } from "@prisma/client";
import { enqueueAnalyzeFile } from "./post-upload";
import { cleanupExtractDir, extractZipSafely } from "./zip-extract";

async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (c) => hash.update(c));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export async function runExtractZipJob(
  importId: string,
  parentFileId: string,
): Promise<void> {
  const parent = await prisma.importFile.findFirst({
    where: { id: parentFileId, importId },
  });
  if (!parent?.storedPath) throw new Error("Zip file missing");

  const destDir = join(
    getStorageRoot(),
    "extracted",
    importId,
    parentFileId,
  );

  try {
    const members = await extractZipSafely(parent.storedPath, destDir);
    if (!members.length) {
      throw new Error("Zip contained no supported spreadsheets (.csv, .xlsx, .xls)");
    }

    for (const member of members) {
      const size = (await stat(member.outPath)).size;
      const sha256 = await hashFile(member.outPath);
      const baseName = member.relativePath.split("/").pop() ?? member.relativePath;
      const child = await prisma.importFile.create({
        data: {
          importId,
          originalName: baseName,
          sizeBytes: BigInt(size),
          storedPath: member.outPath,
          sha256,
          totalChunks: 1,
          receivedChunks: [0],
          status: ImportFileStatus.UPLOADED,
          parentFileId,
          extractedFromZip: true,
        },
      });
      await enqueueAnalyzeFile(importId, child.id);
    }

    await prisma.importFile.update({
      where: { id: parentFileId },
      data: { status: ImportFileStatus.ANALYZED, errorMessage: null },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zip extraction failed";
    await prisma.importFile.update({
      where: { id: parentFileId },
      data: { status: ImportFileStatus.FAILED, errorMessage: message },
    });
    await cleanupExtractDir(destDir);
    throw error;
  }
}