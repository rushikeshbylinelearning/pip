/** Holds File objects briefly across client navigation after a page-wide drop. */
const pending = new Map<string, File[]>();

export function stashPendingFiles(importId: string, files: File[]) {
  pending.set(importId, files);
}

export function takePendingFiles(importId: string): File[] | undefined {
  const files = pending.get(importId);
  pending.delete(importId);
  return files;
}