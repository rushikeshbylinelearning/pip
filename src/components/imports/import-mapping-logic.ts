import {
  MAPPING_EXTRA,
  MAPPING_IGNORE,
  autoMapHeaders,
  normalizeHeaderLabel,
  validateSheetMapping,
  type MappingChoice,
  type MappingOptions,
} from "@/modules/prospects/import";
import { validateOrgSheetMapping } from "@/modules/imports/org-import/mapping";
import { parseImportDate } from "@/modules/prospects/import-transforms";
import type { ImportSheetDto } from "@/components/imports/import-dto";

export type ColumnBucket = "needs_check" | "matched" | "extra" | "empty";

export type ColumnView = {
  header: string;
  index: number;
  displayName: string;
  samples: string[];
  choice: MappingChoice;
  bucket: ColumnBucket;
  unnamed: boolean;
  empty: boolean;
  suggestion?: MappingChoice;
  suggestionReason?: string;
  duplicateOf?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const UNNAMED_RE = /^Column\s+(\d+)$/i;

export function displayColumnName(header: string, index: number): string {
  const unnamed = unnamedColumnNumber(header, index);
  if (unnamed != null) return `Unnamed column (column ${unnamed})`;
  return header;
}

export function unnamedColumnNumber(header: string, index: number): number | null {
  const trimmed = header.trim();
  if (!trimmed) return index + 1;
  const match = trimmed.match(UNNAMED_RE);
  if (match) return Number(match[1]);
  return null;
}

export function columnSamples(
  sheet: Pick<ImportSheetDto, "headers" | "sampleRows">,
  header: string,
): string[] {
  const idx = sheet.headers.indexOf(header);
  if (idx < 0) return [];
  const values: string[] = [];
  for (const row of sheet.sampleRows ?? []) {
    const value = String(row[idx] ?? "").trim();
    if (value) values.push(value);
    if (values.length >= 3) break;
  }
  return values;
}

export function columnIsEmpty(
  sheet: Pick<ImportSheetDto, "headers" | "sampleRows" | "rowCount">,
  header: string,
): boolean {
  const idx = sheet.headers.indexOf(header);
  if (idx < 0) return true;
  const rows = sheet.sampleRows ?? [];
  if (!rows.length) return sheet.rowCount <= 0;
  return rows.every((row) => !String(row[idx] ?? "").trim());
}

function looksLikeEmail(value: string) {
  return EMAIL_RE.test(value.trim());
}

export function detectSenderEmailColumn(
  sheet: Pick<ImportSheetDto, "headers" | "sampleRows" | "mapping">,
): { header: string; reason: string } | null {
  const mapping = sheet.mapping ?? {};
  const emailHeaders = sheet.headers.filter((header) => {
    const choice = mapping[header];
    const label = normalizeHeaderLabel(header.replace(/\s+\(\d+\)$/, ""));
    return (
      choice === "email" ||
      label === "email" ||
      label.startsWith("email ") ||
      /^email \(\d+\)$/i.test(header)
    );
  });
  if (emailHeaders.length < 2) return null;

  const primary =
    emailHeaders.find((h) => mapping[h] === "email") ?? emailHeaders[0]!;
  const primaryIdx = sheet.headers.indexOf(primary);

  for (const header of emailHeaders) {
    if (header === primary) continue;
    const idx = sheet.headers.indexOf(header);
    const values: string[] = [];
    let sameAsPrimary = 0;
    let compared = 0;
    for (const row of sheet.sampleRows ?? []) {
      const value = String(row[idx] ?? "").trim().toLowerCase();
      if (!value) continue;
      values.push(value);
      const primaryValue = String(row[primaryIdx] ?? "").trim().toLowerCase();
      if (primaryValue) {
        compared++;
        if (value === primaryValue) sameAsPrimary++;
      }
    }
    if (!values.length) continue;
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    const topCount = Math.max(...counts.values());
    const mostlySameAddress =
      values.every(looksLikeEmail) && topCount / values.length >= 0.7;
    const repeatsPrimary =
      compared > 0 && sameAsPrimary / compared >= 0.8 && values.every(looksLikeEmail);
    if (mostlySameAddress || repeatsPrimary) {
      return {
        header,
        reason:
          "The same address is on most rows, so this looks like your sending account.",
      };
    }
  }
  return null;
}

export function classifySheetColumns(
  sheet: ImportSheetDto,
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES" = "PROSPECTS",
): ColumnView[] {
  const mapping = sheet.mapping ?? {};
  const sender = detectSenderEmailColumn(sheet);
  const used = new Map<string, string>();
  for (const header of sheet.headers) {
    const choice = mapping[header] ?? MAPPING_EXTRA;
    if (choice === MAPPING_EXTRA || choice === MAPPING_IGNORE) continue;
    if (!used.has(choice)) used.set(choice, header);
  }

  return sheet.headers.map((header, index) => {
    const choice = (mapping[header] ?? MAPPING_EXTRA) as MappingChoice;
    const samples = columnSamples(sheet, header);
    const empty = columnIsEmpty(sheet, header);
    const unnamed = unnamedColumnNumber(header, index) != null;
    const duplicateOf =
      choice !== MAPPING_EXTRA &&
      choice !== MAPPING_IGNORE &&
      used.get(choice) &&
      used.get(choice) !== header
        ? used.get(choice)
        : undefined;

    let bucket: ColumnBucket = "matched";
    let suggestion: MappingChoice | undefined;
    let suggestionReason: string | undefined;

    if (empty) {
      bucket = "empty";
    } else if (sender?.header === header && choice !== "outreachEmailAccount") {
      bucket = "needs_check";
      suggestion = "outreachEmailAccount";
      suggestionReason = sender.reason;
    } else if (duplicateOf) {
      bucket = "needs_check";
    } else if (choice === MAPPING_IGNORE && empty) {
      bucket = "empty";
    } else if (choice === MAPPING_IGNORE) {
      bucket = "extra";
    } else if (choice === MAPPING_EXTRA) {
      bucket = "extra";
    } else {
      bucket = "matched";
    }

    if (importType === "ORGANIZATIONS" && bucket === "matched") {
      bucket = "matched";
    }

    return {
      header,
      index,
      displayName: displayColumnName(header, index),
      samples,
      choice: empty && choice === MAPPING_EXTRA ? MAPPING_IGNORE : choice,
      bucket,
      unnamed,
      empty,
      suggestion,
      suggestionReason,
      duplicateOf,
    };
  });
}

export function mappingSummary(columns: ColumnView[]) {
  const matched = columns.filter((c) => c.bucket === "matched").length;
  const needsCheck = columns.filter((c) => c.bucket === "needs_check").length;
  const extra = columns.filter((c) => c.bucket === "extra").length;
  const empty = columns.filter((c) => c.bucket === "empty").length;
  const parts = [
    `${matched} matched`,
    needsCheck
      ? `${needsCheck} needs your check`
      : null,
    empty ? `${empty} empty column${empty === 1 ? "" : "s"} skipped` : null,
    extra ? `${extra} saved as extra information` : null,
  ].filter(Boolean);
  return {
    matched,
    needsCheck,
    extra,
    empty,
    text: parts.join(" · "),
  };
}

export function sheetNeedsCheck(
  sheet: ImportSheetDto,
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES" = "PROSPECTS",
) {
  if (!sheet.included || sheet.rowCount <= 0) return false;
  if (classifySheetColumns(sheet, importType).some((c) => c.bucket === "needs_check")) {
    return true;
  }
  return !requiredMappingMessage(sheet, importType).ok;
}

export function requiredMappingMessage(
  sheet: ImportSheetDto,
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES" = "PROSPECTS",
): { ok: true } | { ok: false; message: string; header?: string } {
  const mapping = sheet.mapping ?? {};
  if (importType === "ORGANIZATIONS") {
    const result = validateOrgSheetMapping(mapping);
    if (result.ok) return { ok: true };
    return {
      ok: false,
      message:
        "Choose which column has the organization name, domain, email, or website.",
    };
  }
  const result = validateSheetMapping(mapping);
  if (result.ok) return { ok: true };
  const targets = new Set(Object.values(mapping));
  const hasName =
    targets.has("fullName") ||
    (targets.has("firstName") && targets.has("lastName"));
  if (!hasName) {
    return {
      ok: false,
      message: "Choose which column has the person's name or email.",
    };
  }
  return {
    ok: false,
    message: "Choose which column has the person's email, LinkedIn, or company.",
  };
}

export function previewProspects(sheet: ImportSheetDto) {
  const mapping = sheet.mapping ?? {};
  const headerIndex = new Map(sheet.headers.map((h, i) => [h, i]));
  const valueFor = (row: string[], choice: MappingChoice) => {
    const header = sheet.headers.find((h) => mapping[h] === choice);
    if (!header) return "";
    return String(row[headerIndex.get(header) ?? -1] ?? "").trim();
  };

  return (sheet.sampleRows ?? []).slice(0, 3).map((row) => {
    const first = valueFor(row, "firstName");
    const last = valueFor(row, "lastName");
    const full = valueFor(row, "fullName") || [first, last].filter(Boolean).join(" ");
    return {
      name: full || "Unnamed prospect",
      title: valueFor(row, "title"),
      company: valueFor(row, "org.organization"),
      email: valueFor(row, "email"),
      campaign: valueFor(row, "campaignName"),
    };
  });
}

export function dateColumnHeader(sheet: ImportSheetDto): string | null {
  const mapping = sheet.mapping ?? {};
  return sheet.headers.find((h) => mapping[h] === "sourceDate") ?? null;
}

export function dateFormatExample(
  raw: string,
  order: "DMY" | "MDY",
): { ok: boolean; label: string; otherOrder?: "DMY" | "MDY" } {
  const parsed = parseImportDate(raw, order);
  if (parsed.date) {
    const label = parsed.date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    return { ok: true, label: `${raw} → ${label}` };
  }
  const other = order === "DMY" ? "MDY" : "DMY";
  const otherParsed = parseImportDate(raw, other);
  if (otherParsed.date) {
    return {
      ok: false,
      label: `${raw} does not work with this date format.`,
      otherOrder: other,
    };
  }
  return { ok: false, label: `${raw} could not be read as a date.` };
}

export function statusSampleValues(sheet: ImportSheetDto): string[] {
  const mapping = sheet.mapping ?? {};
  const header = sheet.headers.find((h) => mapping[h] === "status");
  if (!header) return [];
  const idx = sheet.headers.indexOf(header);
  const values = new Set<string>();
  for (const row of sheet.sampleRows ?? []) {
    const value = String(row[idx] ?? "").trim();
    if (value) values.add(value);
  }
  return [...values];
}

export function defaultMappingForSheet(
  sheet: ImportSheetDto,
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES",
): Record<string, MappingChoice> {
  const base =
    importType === "ORGANIZATIONS"
      ? Object.fromEntries(
          sheet.headers.map((h) => [h, (sheet.mapping ?? {})[h] ?? MAPPING_EXTRA]),
        )
      : autoMapHeaders(sheet.headers);
  const next = { ...base, ...(sheet.mapping ?? {}) };
  for (const header of sheet.headers) {
    if (columnIsEmpty(sheet, header)) next[header] = MAPPING_IGNORE;
  }
  const sender = detectSenderEmailColumn({ ...sheet, mapping: next });
  if (sender && next[sender.header] === "email") {
    next[sender.header] = MAPPING_EXTRA;
  }
  return next;
}

export function identicalHeaderGroups(sheets: ImportSheetDto[]) {
  const groups = new Map<string, ImportSheetDto[]>();
  for (const sheet of sheets) {
    if (!sheet.included || sheet.rowCount <= 0) continue;
    const key = sheet.headers.map((h) => normalizeHeaderLabel(h)).join("|");
    const list = groups.get(key) ?? [];
    list.push(sheet);
    groups.set(key, list);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export function sheetStatusLabel(
  sheet: ImportSheetDto,
  importType: "PROSPECTS" | "ORGANIZATIONS" | "BOUNCES",
): "Ready" | "Needs check" | "Skipped" {
  if (!sheet.included || sheet.rowCount <= 0) return "Skipped";
  return sheetNeedsCheck(sheet, importType) ? "Needs check" : "Ready";
}

export type { MappingOptions };
