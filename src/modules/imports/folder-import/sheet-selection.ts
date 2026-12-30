import * as XLSX from "xlsx";

import {
  MAPPING_EXTRA,
  MAPPING_IGNORE,
  type MappingChoice,
  validateSheetMapping,
} from "@/modules/prospects/import";

const EXCLUDE_NAME_PHRASES = [
  "planner",
  "plan",
  "planning",
  "schedule",
  "calendar",
  "timeline",
  "summary",
  "dashboard",
  "pivot",
  "chart",
  "report",
  "stats",
  "instructions",
  "readme",
  "notes",
  "guide",
  "lookup",
  "dropdown",
  "list values",
  "master data",
  "config",
  "settings",
  "template",
  "sample",
  "example",
  "hidden",
] as const;

export type SheetDisposition =
  | { kind: "include" }
  | { kind: "exclude"; reason: string }
  | { kind: "needs_decision"; reason: string }
  | { kind: "needs_mapping"; reason: string };

export function normalizeSheetToken(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sheetNameLooksNonData(sheetName: string): boolean {
  const n = normalizeSheetToken(sheetName);
  if (!n) return false;
  for (const phrase of EXCLUDE_NAME_PHRASES) {
    if (phrase.includes(" ")) {
      if (n.includes(phrase)) return true;
    } else {
      const words = n.split(" ");
      if (words.includes(phrase)) return true;
    }
  }
  return false;
}

export function mappingHasProspectIdentity(
  mapping: Record<string, MappingChoice>,
): boolean {
  const targets = new Set(Object.values(mapping));
  const hasFullName = targets.has("fullName");
  const hasFirstLast = targets.has("firstName") && targets.has("lastName");
  const hasIdentity = hasFullName || hasFirstLast;
  const hasContact =
    targets.has("email") ||
    targets.has("linkedinUrl") ||
    targets.has("org.organization");
  return hasIdentity && hasContact;
}

export function classifyImportSheet(input: {
  sheetName: string;
  rowCount: number;
  mapping: Record<string, MappingChoice>;
  hidden: boolean;
}): SheetDisposition {
  const nameLooksPlanner = sheetNameLooksNonData(input.sheetName);
  const hasProspectCols = mappingHasProspectIdentity(input.mapping);

  if (nameLooksPlanner && hasProspectCols) {
    return {
      kind: "needs_decision",
      reason:
        "Sheet name looks like planning/metadata but columns match prospect data",
    };
  }
  if (nameLooksPlanner) {
    return { kind: "exclude", reason: "Non-data sheet name (planner/metadata)" };
  }
  if (input.hidden) {
    return { kind: "exclude", reason: "Hidden worksheet" };
  }
  if (input.rowCount < 2) {
    return { kind: "exclude", reason: "Fewer than 2 data rows" };
  }
  if (!hasProspectCols) {
    return {
      kind: "exclude",
      reason: "No person + contact columns (name and email/LinkedIn/company)",
    };
  }

  const validation = validateSheetMapping(input.mapping);
  if (!validation.ok) {
    return { kind: "needs_mapping", reason: validation.message };
  }

  return { kind: "include" };
}

export function ensureNoIgnoreMapping(
  mapping: Record<string, MappingChoice>,
): Record<string, MappingChoice> {
  const out: Record<string, MappingChoice> = {};
  for (const [header, choice] of Object.entries(mapping)) {
    out[header] = choice === MAPPING_IGNORE ? MAPPING_EXTRA : choice;
  }
  return out;
}

const DEFAULT_EVENT_TOKENS = ["GESS"];

export function inferSourceCategory(
  fileLabel: string,
  sheetName: string,
): "EVENT" | "MANUAL" {
  const extra = (process.env.FOLDER_IMPORT_EVENT_TOKENS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const tokens = [...DEFAULT_EVENT_TOKENS, ...extra];
  const hay = `${fileLabel} ${sheetName}`.toUpperCase();
  for (const tok of tokens) {
    if (hay.includes(tok.toUpperCase())) return "EVENT";
  }
  return "MANUAL";
}

export function buildMappingOptions(input: {
  fileLabel: string;
  sheetName: string;
  mapping: Record<string, MappingChoice>;
}): {
  campaignMode: "column" | "none";
  sourceDescription: string;
  sourceCategory: "EVENT" | "MANUAL";
} {
  const targets = new Set(Object.values(input.mapping));
  const campaignMode = targets.has("campaignName") ? "column" : "none";
  return {
    campaignMode,
    sourceDescription: `${input.fileLabel} / ${input.sheetName}`,
    sourceCategory: inferSourceCategory(input.fileLabel, input.sheetName),
  };
}

/** Sheet visibility from workbook metadata (no ExcelJS stream — avoids Windows temp ENOENT). */
export async function loadWorkbookHiddenSheets(
  storedPath: string,
  originalName: string,
): Promise<Map<string, boolean>> {
  const hidden = new Map<string, boolean>();
  const lower = originalName.toLowerCase();
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls")) {
    return hidden;
  }

  try {
    const wb = XLSX.readFile(storedPath, {
      bookSheets: true,
      sheetStubs: true,
      cellDates: false,
      cellStyles: false,
    });
    for (const sheetName of wb.SheetNames) {
      const meta = wb.Workbook?.Sheets?.find((s) => s.name === sheetName);
      const isHidden = meta?.Hidden === 1 || meta?.Hidden === 2;
      hidden.set(sheetName, Boolean(isHidden));
    }
  } catch {
    // Analyze step already excludes hidden sheets when possible; proceed without metadata.
  }
  return hidden;
}

export async function hashFileAtPath(filePath: string): Promise<string> {
  const { hashFileSha256 } = await import("@/modules/imports/file-security");
  return hashFileSha256(filePath);
}

export function isSkippablePathEntry(name: string): boolean {
  if (!name) return true;
  if (name.startsWith("~$")) return true;
  if (name.startsWith(".")) return true;
  return false;
}