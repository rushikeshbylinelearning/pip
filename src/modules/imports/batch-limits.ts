/** Batch import limits (override via env for tests). */
export const IMPORT_BATCH_MAX_FILES = Number(
  process.env.IMPORT_BATCH_MAX_FILES ?? "50",
);
export const IMPORT_BATCH_MAX_TOTAL_BYTES = Number(
  process.env.IMPORT_BATCH_MAX_TOTAL_BYTES ?? String(10 * 1024 ** 3),
);
export const IMPORT_BATCH_MAX_FILE_BYTES = Number(
  process.env.IMPORT_BATCH_MAX_FILE_BYTES ?? String(2 * 1024 ** 3),
);
export const IMPORT_BATCH_MAX_ROWS_WARN = Number(
  process.env.IMPORT_BATCH_MAX_ROWS_WARN ?? "2000000",
);
export const IMPORT_UPLOAD_FILE_CONCURRENCY = Number(
  process.env.IMPORT_UPLOAD_FILE_CONCURRENCY ?? "2",
);
export const IMPORT_ANALYZE_FILE_CONCURRENCY = Number(
  process.env.IMPORT_ANALYZE_FILE_CONCURRENCY ?? "2",
);

export const ZIP_MAX_ENTRIES = 200;
export const ZIP_MAX_UNCOMPRESSED_BYTES = 10 * 1024 ** 3;
export const ZIP_MAX_COMPRESSION_RATIO = 100;

export const ALLOWED_UPLOAD_EXT = new Set([
  ".csv",
  ".xlsx",
  ".xls",
  ".zip",
]);

export function clientResumeKey(input: {
  name: string;
  size: number;
  lastModified: number;
}): string {
  return `${input.name}::${input.size}::${input.lastModified}`;
}