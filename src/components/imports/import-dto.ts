import type { ImportLiveProgress } from "@/modules/imports/live-progress";
import type { MappingChoice, MappingOptions } from "@/modules/prospects/import";

export type ImportSheetDto = {
  id: string;
  sheetName: string;
  headers: string[];
  rowCount: number;
  sampleRows: string[][];
  mapping: Record<string, MappingChoice> | null;
  mappingOptions?: MappingOptions | null;
  included: boolean;
  headerSignature?: string | null;
};

export type ImportFileDto = {
  id: string;
  originalName: string;
  sizeBytes: string;
  totalChunks: number;
  receivedChunks: number[];
  status: string;
  errorMessage?: string | null;
  clientResumeKey?: string | null;
  sheets: ImportSheetDto[];
};

export type ImportDto = {
  id: string;
  name: string;
  type?: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES";
  status: string;
  totalRows: number;
  processedRows: number;
  progressPercent: number;
  newCount?: number;
  mergeCount?: number;
  conflictCount?: number;
  duplicateInFileCount?: number;
  possibleDuplicateCount?: number;
  skippedCount?: number;
  errorCount?: number;
  currentStage?: string | null;
  completedAt?: string | null;
  errorMessage?: string | null;
  liveProgress?: ImportLiveProgress | null;
  savedMatchingName?: string | null;
  files: ImportFileDto[];
};

export const WIZARD_STEPS = [
  { key: "upload", label: "Upload" },
  { key: "match", label: "Match columns" },
  { key: "check", label: "Check" },
  { key: "import", label: "Import" },
  { key: "done", label: "Done" },
] as const;

export type WizardStepKey = (typeof WIZARD_STEPS)[number]["key"];

export function wizardStepFromStatus(status: string): number {
  switch (status) {
    case "UPLOADING":
    case "ANALYZING":
      return 0;
    case "MAPPING":
      return 1;
    case "VALIDATING":
    case "REVIEW":
      return 2;
    case "IMPORTING":
    case "PAUSED":
      return 3;
    case "COMPLETED":
    case "FAILED":
    case "CANCELLED":
    case "ROLLED_BACK":
      return 4;
    default:
      return 0;
  }
}

export function stepKeyFromIndex(index: number): WizardStepKey {
  return WIZARD_STEPS[Math.max(0, Math.min(4, index))]!.key;
}

export function stepIndexFromKey(key: string | null): number | null {
  if (!key) return null;
  const idx = WIZARD_STEPS.findIndex((s) => s.key === key);
  return idx >= 0 ? idx : null;
}

export function allSheets(imp: ImportDto) {
  return imp.files.flatMap((file) =>
    [...file.sheets]
      .sort((a, b) => a.sheetName.localeCompare(b.sheetName))
      .map((sheet) => ({
        ...sheet,
        fileName: file.originalName,
        fileId: file.id,
      })),
  );
}

export function isEmptySheet(sheet: { rowCount: number }) {
  return sheet.rowCount <= 0;
}

export function includedDataSheets(imp: ImportDto) {
  return allSheets(imp).filter((s) => s.included && !isEmptySheet(s));
}
