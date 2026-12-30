import { writeFile } from "node:fs/promises";

import { prisma } from "@/lib/db";
import { MAPPING_FIELD_LABELS, MAPPING_EXTRA } from "@/modules/prospects/import";
import type { MappingChoice } from "@/modules/prospects/import";
import { Prisma } from "@prisma/client";

import type { DiscoverFilesResult } from "./discover-files";
import type { SheetDisposition } from "./sheet-selection";

export type FileSheetReport = {
  file: string;
  sheets: Array<{
    name: string;
    disposition: SheetDisposition["kind"];
    reason?: string;
    headerRowIndex?: number;
    rowCount?: number;
    mapping?: Record<string, string>;
    extraColumns?: string[];
  }>;
};

export type ImportReportData = {
  importId: string;
  folderPath: string;
  generatedAt: string;
  discovery: DiscoverFilesResult;
  perFile: FileSheetReport[];
  totals: {
    rowsRead: number;
    new: number;
    matchExisting: number;
    conflicts: number;
    duplicateInImport: number;
    possibleDuplicate: number;
    skipped: number;
    errors: number;
    warnings: number;
  };
  topConflicts: Array<{
    file: string;
    sheet: string;
    row: number;
    conflicts: unknown;
  }>;
  topCrossFileDuplicates: Array<{
    normEmail: string | null;
    normLinkedin: string | null;
    rows: Array<{ file: string; sheet: string; row: number }>;
  }>;
};

function labelForMapping(choice: MappingChoice): string {
  if (choice === MAPPING_EXTRA) return "Keep as extra data";
  return MAPPING_FIELD_LABELS[choice] ?? choice;
}

export async function collectReportData(
  importId: string,
  folderPath: string,
  discovery: DiscoverFilesResult,
  perFile: FileSheetReport[],
): Promise<ImportReportData> {
  const imp = await prisma.import.findUnique({ where: { id: importId } });
  const fileNames = await prisma.importFile.findMany({
    where: { importId },
    select: { id: true, originalName: true },
  });
  const fileById = new Map(fileNames.map((f) => [f.id, f.originalName]));

  const grouped = await prisma.importStagingRow.groupBy({
    by: ["status"],
    where: { importId },
    _count: { _all: true },
  });
  const statusMap = new Map(grouped.map((g) => [g.status, g._count._all]));

  const withConflicts = await prisma.importStagingRow.count({
    where: {
      importId,
      status: "MATCH_EXISTING",
      conflicts: { not: Prisma.DbNull },
    },
  });

  const warnings = await prisma.importStagingRow.count({
    where: {
      importId,
      status: { notIn: ["SKIPPED", "ERROR"] },
      errors: { not: Prisma.DbNull },
    },
  });

  const topConflicts = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: "MATCH_EXISTING",
      conflicts: { not: Prisma.DbNull },
    },
    take: 20,
    orderBy: { rowNumber: "asc" },
    select: {
      fileId: true,
      sheetName: true,
      rowNumber: true,
      conflicts: true,
    },
  });

  const dupRows = await prisma.importStagingRow.findMany({
    where: {
      importId,
      status: "DUPLICATE_IN_IMPORT",
    },
    select: {
      fileId: true,
      sheetName: true,
      rowNumber: true,
      normEmail: true,
      normLinkedin: true,
    },
    take: 5000,
  });

  const dupGroups = new Map<
    string,
    ImportReportData["topCrossFileDuplicates"][0]
  >();
  for (const row of dupRows) {
    const key =
      row.normEmail?.toLowerCase() ??
      row.normLinkedin ??
      `row:${row.fileId}:${row.rowNumber}`;
    const g = dupGroups.get(key) ?? {
      normEmail: row.normEmail,
      normLinkedin: row.normLinkedin,
      rows: [],
    };
    g.rows.push({
      file: fileById.get(row.fileId) ?? row.fileId,
      sheet: row.sheetName,
      row: row.rowNumber,
    });
    dupGroups.set(key, g);
  }

  const topCrossFileDuplicates = [...dupGroups.values()]
    .filter((g) => {
      const files = new Set(g.rows.map((r) => r.file));
      return files.size > 1 || g.rows.length > 1;
    })
    .slice(0, 20);

  const rowsRead =
    imp?.totalRows ??
    Array.from(statusMap.values()).reduce((a, b) => a + b, 0);

  return {
    importId,
    folderPath,
    generatedAt: new Date().toISOString(),
    discovery,
    perFile,
    totals: {
      rowsRead,
      new: statusMap.get("NEW") ?? 0,
      matchExisting: (statusMap.get("MATCH_EXISTING") ?? 0) - withConflicts,
      conflicts: withConflicts,
      duplicateInImport: statusMap.get("DUPLICATE_IN_IMPORT") ?? 0,
      possibleDuplicate: statusMap.get("POSSIBLE_DUPLICATE") ?? 0,
      skipped: statusMap.get("SKIPPED") ?? 0,
      errors: statusMap.get("ERROR") ?? 0,
      warnings,
    },
    topConflicts: topConflicts.map((r) => ({
      file: fileById.get(r.fileId) ?? r.fileId,
      sheet: r.sheetName,
      row: r.rowNumber,
      conflicts: r.conflicts,
    })),
    topCrossFileDuplicates,
  };
}

export function formatReportMarkdown(data: ImportReportData): string {
  const lines: string[] = [];
  lines.push(`# Folder import report`);
  lines.push("");
  lines.push(`- **Import ID:** \`${data.importId}\``);
  lines.push(`- **Folder:** \`${data.folderPath}\``);
  lines.push(`- **Generated:** ${data.generatedAt}`);
  lines.push("");
  lines.push(`## Discovery`);
  lines.push(`- Unique files: ${data.discovery.files.length}`);
  lines.push(`- SHA-256 duplicates skipped: ${data.discovery.shaDuplicates.length}`);
  if (data.discovery.shaDuplicates.length) {
    lines.push("");
    for (const d of data.discovery.shaDuplicates) {
      lines.push(`  - \`${d.skippedPath}\` → duplicate of \`${d.keptPath}\``);
    }
  }
  lines.push("");
  lines.push(`## Per file`);
  for (const file of data.perFile) {
    lines.push(`### ${file.file}`);
    for (const sh of file.sheets) {
      lines.push(
        `- **${sh.name}** — ${sh.disposition}${sh.reason ? ` (${sh.reason})` : ""}`,
      );
      if (sh.disposition === "include" && sh.mapping) {
        lines.push(`  - Header row: ${(sh.headerRowIndex ?? 0) + 1}`);
        lines.push(`  - Rows: ${sh.rowCount ?? 0}`);
        lines.push(`  - Mapping:`);
        for (const [col, target] of Object.entries(sh.mapping)) {
          lines.push(`    - ${col} → ${target}`);
        }
        if (sh.extraColumns?.length) {
          lines.push(`  - Extra columns: ${sh.extraColumns.join(", ")}`);
        }
      }
    }
    lines.push("");
  }
  lines.push(`## Totals`);
  const t = data.totals;
  lines.push(`| Metric | Count |`);
  lines.push(`|--------|------:|`);
  lines.push(`| Rows read | ${t.rowsRead} |`);
  lines.push(`| NEW prospects | ${t.new} |`);
  lines.push(`| Match existing (fill empty) | ${t.matchExisting} |`);
  lines.push(`| Conflicts | ${t.conflicts} |`);
  lines.push(`| Duplicates in batch | ${t.duplicateInImport} |`);
  lines.push(`| Possible fuzzy duplicates | ${t.possibleDuplicate} |`);
  lines.push(`| Skipped rows | ${t.skipped} |`);
  lines.push(`| Rows with warnings | ${t.warnings} |`);
  lines.push(`| Errors | ${t.errors} |`);
  lines.push("");
  if (data.topConflicts.length) {
    lines.push(`## Sample conflicts (top ${data.topConflicts.length})`);
    for (const c of data.topConflicts) {
      lines.push(
        `- ${c.file} / ${c.sheet} row ${c.row}: \`${JSON.stringify(c.conflicts)}\``,
      );
    }
    lines.push("");
  }
  if (data.topCrossFileDuplicates.length) {
    lines.push(`## Sample cross-file duplicates`);
    for (const g of data.topCrossFileDuplicates) {
      lines.push(
        `- email=${g.normEmail ?? "—"} linkedin=${g.normLinkedin ?? "—"}: ${g.rows.map((r) => `${r.file}/${r.sheet}#${r.row}`).join(", ")}`,
      );
    }
  }
  lines.push("");
  lines.push(`Review in app: /imports/${data.importId}`);
  return lines.join("\n");
}

export function formatReportCsv(data: ImportReportData): string {
  const rows: string[][] = [
    [
      "file",
      "sheet",
      "disposition",
      "reason",
      "header_row",
      "row_count",
      "column",
      "maps_to",
    ],
  ];
  for (const file of data.perFile) {
    for (const sh of file.sheets) {
      if (sh.mapping && sh.disposition === "include") {
        for (const [col, target] of Object.entries(sh.mapping)) {
          rows.push([
            file.file,
            sh.name,
            sh.disposition,
            sh.reason ?? "",
            String((sh.headerRowIndex ?? 0) + 1),
            String(sh.rowCount ?? ""),
            col,
            target,
          ]);
        }
      } else {
        rows.push([
          file.file,
          sh.name,
          sh.disposition,
          sh.reason ?? "",
          "",
          sh.rowCount != null ? String(sh.rowCount) : "",
          "",
          "",
        ]);
      }
    }
  }
  return rows
    .map((r) =>
      r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");
}

export async function writeImportReports(
  data: ImportReportData,
): Promise<{ mdPath: string; csvPath: string }> {
  const stamp = data.generatedAt.replace(/[:.]/g, "-");
  const base = `import-report-${stamp}`;
  const mdPath = `${base}.md`;
  const csvPath = `${base}.csv`;
  await writeFile(mdPath, formatReportMarkdown(data), "utf8");
  await writeFile(csvPath, formatReportCsv(data), "utf8");
  return { mdPath, csvPath };
}

export function sheetMappingDisplay(
  mapping: Record<string, MappingChoice>,
): { mapping: Record<string, string>; extraColumns: string[] } {
  const display: Record<string, string> = {};
  const extraColumns: string[] = [];
  for (const [col, choice] of Object.entries(mapping)) {
    const label = labelForMapping(choice);
    display[col] = label;
    if (choice === MAPPING_EXTRA) extraColumns.push(col);
  }
  return { mapping: display, extraColumns };
}