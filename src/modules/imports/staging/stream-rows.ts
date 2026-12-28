import { createReadStream } from "node:fs";
import { prisma } from "@/lib/db";
import type { MappingChoice } from "@/modules/prospects/import";
import chardet from "chardet";
import { parse } from "csv-parse";
import ExcelJS from "exceljs";
import iconv from "iconv-lite";
import * as XLSX from "xlsx";
import type { MappingOptions } from "@/modules/prospects/import";
import type { StagingCheckpoint } from "./types";

export type MappedRowYield = {
  fileId: string;
  fileName: string;
  sheetName: string;
  rowNumber: number;
  cells: string[];
  headers: string[];
  mapping: Record<string, MappingChoice>;
  mappingOptions: MappingOptions | null;
};

function rowIsBlank(values: string[]): boolean {
  return values.every((v) => !String(v ?? "").trim());
}

function sheetNameFromCsv(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  return base || "Sheet1";
}

function normalizeEncoding(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes("utf-8") || lower.includes("utf8")) return "utf-8";
  if (lower.includes("1252") || lower.includes("windows")) return "win1252";
  if (lower.includes("utf-16")) return "utf16le";
  return "utf-8";
}

function decodeFileStream(path: string, encoding: string) {
  const raw = createReadStream(path);
  if (encoding === "utf-8") return raw;
  return raw.pipe(iconv.decodeStream(encoding));
}

async function readFirstBytes(path: string, n: number): Promise<Buffer> {
  const { open } = await import("node:fs/promises");
  const fh = await open(path, "r");
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

function detectDelimiter(sample: string): string {
  const candidates = [",", ";", "\t", "|"];
  const line = sample.split(/\r?\n/)[0] ?? "";
  let best = ",";
  let bestCount = 0;
  for (const d of candidates) {
    const count = line.split(d).length;
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

type SheetSpec = {
  fileId: string;
  fileName: string;
  storedPath: string;
  encoding: string | null;
  sheetName: string;
  headerRowIndex: number;
  headers: string[];
  mapping: Record<string, MappingChoice>;
  mappingOptions: MappingOptions | null;
};

export async function* iterateImportMappedRows(
  importId: string,
  resume?: StagingCheckpoint | null,
): AsyncGenerator<MappedRowYield> {
  const imp = await prisma.import.findUnique({
    where: { id: importId },
    include: {
      files: {
        orderBy: { createdAt: "asc" },
        include: { sheets: true },
      },
    },
  });
  if (!imp) return;

  const sheets: SheetSpec[] = [];
  for (const file of imp.files) {
    if (!file.storedPath) continue;
    for (const sheet of file.sheets) {
      if (!sheet.included) continue;
      const mapping = (sheet.mapping ?? {}) as Record<string, MappingChoice>;
      const mappingOptions = (sheet.mappingOptions ?? null) as MappingOptions | null;
      sheets.push({
        fileId: file.id,
        fileName: file.originalName,
        storedPath: file.storedPath,
        encoding: file.encoding,
        sheetName: sheet.sheetName,
        headerRowIndex: sheet.headerRowIndex,
        headers: sheet.headers as string[],
        mapping,
        mappingOptions,
      });
    }
  }

  const stageResume =
    resume && resume.phase === "stage" ? resume : null;
  const resumeSheetIndex = stageResume
    ? sheets.findIndex(
        (s) =>
          s.fileId === stageResume.fileId &&
          s.sheetName === stageResume.sheetName,
      )
    : -1;

  for (let si = 0; si < sheets.length; si++) {
    const spec = sheets[si]!;
    if (resumeSheetIndex >= 0 && si < resumeSheetIndex) continue;
    const minRow =
      resumeSheetIndex >= 0 && si === resumeSheetIndex && stageResume
        ? stageResume.rowNumber
        : 0;

    const ext = spec.fileName.toLowerCase();
    if (ext.endsWith(".csv")) {
      yield* streamCsvMapped(spec, minRow);
    } else if (ext.endsWith(".xlsx")) {
      yield* streamXlsxMapped(spec, minRow);
    } else if (ext.endsWith(".xls")) {
      yield* streamXlsMapped(spec, minRow);
    }
  }
}

async function* streamCsvMapped(
  spec: SheetSpec,
  minRow: number,
): AsyncGenerator<MappedRowYield> {
  let encoding = spec.encoding;
  if (!encoding) {
    const buffer = await readFirstBytes(spec.storedPath, 64 * 1024);
    const detected = chardet.detect(buffer) ?? "UTF-8";
    encoding = normalizeEncoding(detected);
  }
  const delimiter = detectDelimiter(
    (await readFirstBytes(spec.storedPath, 64 * 1024)).toString("latin1"),
  );

  const stream = decodeFileStream(spec.storedPath, encoding);
  const parser = parse({
    delimiter,
    relax_column_count: true,
    skip_empty_lines: false,
  });
  stream.pipe(parser);

  let lineNumber = 0;
  let pastHeader = false;
  for await (const record of parser) {
    const row = (record as string[]).map((c) => String(c ?? ""));
    lineNumber++;
    if (lineNumber <= spec.headerRowIndex + 1 && !pastHeader) {
      if (lineNumber === spec.headerRowIndex + 1) pastHeader = true;
      continue;
    }
    if (rowIsBlank(row)) continue;
    const rowNumber = lineNumber;
    if (rowNumber <= minRow) continue;

    yield {
      fileId: spec.fileId,
      fileName: spec.fileName,
      sheetName: sheetNameFromCsv(spec.fileName),
      rowNumber,
      cells: row,
      headers: spec.headers,
      mapping: spec.mapping,
      mappingOptions: spec.mappingOptions,
    };
  }
}

async function* streamXlsxMapped(
  spec: SheetSpec,
  minRow: number,
): AsyncGenerator<MappedRowYield> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(spec.storedPath, {
    entries: "emit",
  });

  let sheetIndex = -1;
  for await (const worksheetReader of reader) {
    sheetIndex++;
    const sheetName =
      (worksheetReader as { name?: string }).name || `Sheet${sheetIndex + 1}`;
    if (sheetName !== spec.sheetName) continue;

    let rowNumber = 0;
    let pastHeader = false;
    for await (const row of worksheetReader) {
      rowNumber++;
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        values[col - 1] = String(cell.text ?? "").trim();
      });

      if (rowNumber <= spec.headerRowIndex + 1 && !pastHeader) {
        if (rowNumber === spec.headerRowIndex + 1) pastHeader = true;
        continue;
      }
      if (rowIsBlank(values)) continue;
      if (rowNumber <= minRow) continue;

      yield {
        fileId: spec.fileId,
        fileName: spec.fileName,
        sheetName: spec.sheetName,
        rowNumber,
        cells: values,
        headers: spec.headers,
        mapping: spec.mapping,
        mappingOptions: spec.mappingOptions,
      };
    }
    return;
  }
}

async function* streamXlsMapped(
  spec: SheetSpec,
  minRow: number,
): AsyncGenerator<MappedRowYield> {
  const workbook = XLSX.readFile(spec.storedPath, { cellDates: false });
  const sheet = workbook.Sheets[spec.sheetName];
  if (!sheet) return;

  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    defval: "",
  }) as string[][];

  for (let i = spec.headerRowIndex + 1; i < rows.length; i++) {
    const cells = (rows[i] ?? []).map(String);
    if (rowIsBlank(cells)) continue;
    const rowNumber = i + 1;
    if (rowNumber <= minRow) continue;
    yield {
      fileId: spec.fileId,
      fileName: spec.fileName,
      sheetName: spec.sheetName,
      rowNumber,
      cells,
      headers: spec.headers,
      mapping: spec.mapping,
      mappingOptions: spec.mappingOptions,
    };
  }
}