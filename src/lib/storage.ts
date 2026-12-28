import { mkdir } from "node:fs/promises";
import path from "node:path";

export const CHUNK_SIZE_BYTES = 5 * 1024 * 1024;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function getStorageRoot(): string {
  return path.resolve(
    process.env.STORAGE_DIR?.trim() || path.join(process.cwd(), "storage"),
  );
}

export function assertStorageId(value: string, label: string): void {
  if (!UUID_RE.test(value)) {
    throw new Error(`Invalid ${label}`);
  }
}

/** Resolves a path under STORAGE_DIR; rejects traversal outside the root. */
export function resolveStoragePath(...segments: string[]): string {
  const root = getStorageRoot();
  const resolved = path.resolve(root, ...segments);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(prefix)) {
    throw new Error("Invalid storage path");
  }
  return resolved;
}

export function uploadPartsDir(importId: string, fileId: string): string {
  assertStorageId(importId, "importId");
  assertStorageId(fileId, "fileId");
  return resolveStoragePath("uploads", importId, fileId);
}

export function chunkPartPath(
  importId: string,
  fileId: string,
  chunkIndex: number,
): string {
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new Error("Invalid chunk index");
  }
  return path.join(uploadPartsDir(importId, fileId), `${chunkIndex}.part`);
}

export function assembledFilePath(importId: string, fileId: string): string {
  assertStorageId(importId, "importId");
  assertStorageId(fileId, "fileId");
  return resolveStoragePath("uploads", importId, `${fileId}.dat`);
}

export async function ensureDir(dir: string): Promise<void> {
  const root = getStorageRoot();
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (!dir.startsWith(prefix) && dir !== root) {
    throw new Error("Invalid storage directory");
  }
  await mkdir(dir, { recursive: true });
}