import type { MappingOptions } from "@/modules/prospects/import";
import type { NormalizedProspectRow } from "./types";

export function applySheetRowOptions(
  normalized: NormalizedProspectRow,
  ctx: {
    fileName: string;
    sheetName: string;
    mappingOptions: MappingOptions | null;
  },
): NormalizedProspectRow {
  const opts = ctx.mappingOptions;
  if (!opts) return normalized;

  if (!normalized.campaignName) {
    switch (opts.campaignMode) {
      case "sheet_name":
        normalized.campaignName = ctx.sheetName;
        break;
      case "file_name":
        normalized.campaignName = ctx.fileName.replace(/\.[^.]+$/, "") || ctx.fileName;
        break;
      case "fixed":
        if (opts.campaignFixedName?.trim()) {
          normalized.campaignName = opts.campaignFixedName.trim();
        }
        break;
      default:
        break;
    }
  }

  return normalized;
}

export function assignedToForSheet(
  importDefault: string | null | undefined,
  mappingOptions: MappingOptions | null,
): string | null {
  return mappingOptions?.assignedToId?.trim() || importDefault || null;
}