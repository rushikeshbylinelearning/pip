import type { Import, ImportFile, ImportSheet, User } from "@prisma/client";

export type ImportFileDto = Omit<ImportFile, "sizeBytes" | "lastModifiedMs"> & {
  sizeBytes: string;
  lastModifiedMs: string | null;
};

export type ImportWithRelations = Import & {
  createdBy: Pick<User, "id" | "name" | "email">;
  files: (ImportFile & { sheets: ImportSheet[] })[];
};

export function serializeFile(file: ImportFile & { sheets?: ImportSheet[] }) {
  return {
    ...file,
    sizeBytes: file.sizeBytes.toString(),
    lastModifiedMs:
      file.lastModifiedMs != null ? file.lastModifiedMs.toString() : null,
    sheets: file.sheets ?? [],
  };
}

export function serializeImport(imp: ImportWithRelations) {
  return {
    ...imp,
    files: imp.files.map((f) => serializeFile(f)),
    progressPercent:
      imp.totalRows > 0
        ? Math.min(
            100,
            Math.round(
              (Math.min(imp.processedRows, imp.totalRows) / imp.totalRows) * 100,
            ),
          )
        : imp.status === "MAPPING" ||
            imp.status === "REVIEW" ||
            imp.status === "COMPLETED"
          ? 100
          : 0,
  };
}

export function wizardStepFromStatus(
  status: Import["status"],
): 1 | 2 | 3 | 4 | 5 {
  switch (status) {
    case "UPLOADING":
    case "ANALYZING":
      return 1;
    case "MAPPING":
      return 2;
    case "VALIDATING":
    case "REVIEW":
      return 3;
    case "IMPORTING":
    case "PAUSED":
      return 4;
    case "COMPLETED":
    case "FAILED":
    case "CANCELLED":
    case "ROLLED_BACK":
      return 5;
    default:
      return 1;
  }
}