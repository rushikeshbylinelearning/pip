import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

import { prisma } from "@/lib/db";
import {
  assembledFilePath,
  chunkPartPath,
  ensureDir,
  getStorageRoot,
} from "@/lib/storage";
import { ImportFileStatus } from "@prisma/client";

export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_XLS_BYTES = 50 * 1024 * 1024;

const ALLOWED_EXT = new Set([".csv", ".xlsx", ".xls", ".zip"]);

export function extnameLower(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

export function validateFileRegistration(
  originalName: string,
  sizeBytes: bigint,
): { ok: true } | { ok: false; message: string } {
  const ext = extnameLower(originalName);
  if (!ALLOWED_EXT.has(ext)) {
    return {
      ok: false,
      message: "Allowed types: .csv, .xlsx, .xls, .zip",
    };
  }
  if (sizeBytes > BigInt(MAX_FILE_BYTES)) {
    return { ok: false, message: "Maximum file size is 2GB" };
  }
  if (ext === ".xls" && sizeBytes > BigInt(MAX_XLS_BYTES)) {
    return {
      ok: false,
      message:
        ".xls files are limited to 50MB. Save as .xlsx for larger spreadsheets.",
    };
  }
  return { ok: true };
}

export async function registerImportFile(input: {
  importId: string;
  originalName: string;
  sizeBytes: bigint;
  totalChunks: number;
  lastModifiedMs?: bigint;
  clientResumeKey?: string;
  allowDuplicateSha256?: boolean;
}) {
  const check = validateFileRegistration(input.originalName, input.sizeBytes);
  if (!check.ok) {
    throw new Error(check.message);
  }

  return prisma.importFile.create({
    data: {
      importId: input.importId,
      originalName: input.originalName,
      sizeBytes: input.sizeBytes,
      totalChunks: input.totalChunks,
      receivedChunks: [],
      status: ImportFileStatus.UPLOADING,
      lastModifiedMs: input.lastModifiedMs,
      clientResumeKey: input.clientResumeKey,
    },
  });
}

export async function markChunkReceived(
  importId: string,
  fileId: string,
  chunkIndex: number,
  buffer: Buffer,
) {
  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId },
  });
  if (!file) throw new Error("File not found");
  if (chunkIndex < 0 || chunkIndex >= file.totalChunks) {
    throw new Error("Invalid chunk index");
  }

  await ensureDirForFile(importId, fileId);
  const partPath = chunkPartPath(importId, fileId, chunkIndex);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(partPath, buffer);

  const chunks = new Set(file.receivedChunks);
  chunks.add(chunkIndex);
  const received = [...chunks].sort((a, b) => a - b);

  return prisma.importFile.update({
    where: { id: fileId },
    data: {
      receivedChunks: received,
      updatedAt: new Date(),
    },
  });
}

async function ensureDirForFile(importId: string, fileId: string) {
  const { uploadPartsDir } = await import("@/lib/storage");
  const dir = uploadPartsDir(importId, fileId);
  await ensureDir(dir);
  return dir;
}

export async function assembleImportFile(importId: string, fileId: string) {
  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId },
  });
  if (!file) throw new Error("File not found");

  if (file.receivedChunks.length !== file.totalChunks) {
    throw new Error("Not all chunks uploaded");
  }

  const outPath = assembledFilePath(importId, fileId);
  await ensureDir(getStorageRoot());
  const { createWriteStream: cws } = await import("node:fs");
  const out = cws(outPath);

  for (let i = 0; i < file.totalChunks; i++) {
    const part = chunkPartPath(importId, fileId, i);
    await pipeline(createReadStream(part), out, { end: false });
  }
  await new Promise<void>((resolve, reject) => {
    out.end(() => resolve());
    out.on("error", reject);
  });

  const sha256 = await hashFile(outPath);

  const partsDir = (await import("@/lib/storage")).uploadPartsDir(importId, fileId);
  await rm(partsDir, { recursive: true, force: true });

  return prisma.importFile.update({
    where: { id: fileId },
    data: {
      storedPath: outPath,
      sha256,
      status: ImportFileStatus.UPLOADED,
    },
  });
}

async function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export async function removeImportFile(importId: string, fileId: string) {
  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId },
  });
  if (!file) return;

  try {
    if (file.storedPath) {
      await rm(file.storedPath, { force: true });
    }
    const partsDir = (await import("@/lib/storage")).uploadPartsDir(
      importId,
      fileId,
    );
    await rm(partsDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }

  await prisma.importFile.delete({ where: { id: fileId } });
}

export async function listPartChunkIndexes(
  importId: string,
  fileId: string,
): Promise<number[]> {
  const dir = (await import("@/lib/storage")).uploadPartsDir(importId, fileId);
  try {
    const names = await readdir(dir);
    return names
      .filter((n) => n.endsWith(".part"))
      .map((n) => parseInt(n.replace(".part", ""), 10))
      .filter((n) => !Number.isNaN(n));
  } catch {
    return [];
  }
}

export async function syncReceivedChunksFromDisk(
  importId: string,
  fileId: string,
) {
  const onDisk = await listPartChunkIndexes(importId, fileId);
  if (onDisk.length === 0) return;
  const file = await prisma.importFile.findUnique({ where: { id: fileId } });
  if (!file) return;
  const merged = [...new Set([...file.receivedChunks, ...onDisk])].sort(
    (a, b) => a - b,
  );
  await prisma.importFile.update({
    where: { id: fileId },
    data: { receivedChunks: merged },
  });
}