import { createReadStream } from "node:fs";
import { prisma } from "@/lib/db";
import {
  autoMapHeaders,
  uniqueSheetHeaders,
  detectHeaderRowIndex,
  type MappingChoice,
} from "@/modules/prospects/import";
import { buildHeaderSignature } from "@/modules/prospects/import-signature";
import { syncSheetMappingGroups } from "@/modules/imports/mapping-groups";
import { ImportFileStatus, Prisma } from "@prisma/client";
import chardet from "chardet";
import { parse } from "csv-parse";
import ExcelJS from "exceljs";
import iconv from "iconv-lite";
import * as XLSX from "xlsx";

export type AnalyzeCheckpoint = {
  phase: "analyze";
  fileIndex: number;
  sheetIndex: number;
  rowOffset?: number;
};

let shutdownRequested = false;

export function requestAnalyzeShutdown() {
  shutdownRequested = true;
}

export function resetAnalyzeShutdown() {
  shutdownRequested = false;
}

function rowIsBlank(values: string[]): boolean {
  return values.every((v) => !String(v ?? "").trim());
}

function sheetNameFromCsv(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  return base || "Sheet1";
}

async function loadTemplateMapping(signature: string) {
  const tpl = await prisma.mappingTemplate.findUnique({
    where: { headerSignature: signature },
  });
  if (!tpl) return { mapping: null, mappingOptions: null };
  return {
    mapping: (tpl.mapping as Record<string, MappingChoice> | null) ?? null,
    mappingOptions: (tpl.mappingOptions as object | null) ?? null,
  };
}

export async function runAnalyzeImport(importId: string): Promise<void> {
  shutdownRequested = false;

  const imp = await prisma.import.findUnique({
    where: { id: importId },
    include: { files: { orderBy: { createdAt: "asc" } } },
  });
  if (!imp) return;
  if (imp.status !== "ANALYZING" && imp.status !== "MAPPING") {
    if (imp.status === "UPLOADING") return;
  }

  const checkpoint = (imp.checkpoint ?? {
    phase: "analyze",
    fileIndex: 0,
    sheetIndex: 0,
  }) as AnalyzeCheckpoint;

  let fileIndex = checkpoint.fileIndex ?? 0;
  let totalRows = imp.totalRows;
  let processedRows = imp.processedRows;

  for (; fileIndex < imp.files.length; fileIndex++) {
    if (shutdownRequested) {
      await saveCheckpoint(importId, {
        phase: "analyze",
        fileIndex,
        sheetIndex: 0,
      });
      return;
    }

    const file = imp.files[fileIndex]!;
    if (!file.storedPath) continue;
    if (file.status === ImportFileStatus.ANALYZED) continue;

    const ext = file.originalName.toLowerCase();
    try {
      if (ext.endsWith(".csv")) {
        const result = await analyzeCsvFile(importId, file.id, file.storedPath, {
          fileName: file.originalName,
          fileIndex,
          rowOffset:
            fileIndex === checkpoint.fileIndex ? (checkpoint.rowOffset ?? 0) : 0,
          onProgress: async (delta) => {
            processedRows += delta;
            await prisma.import.update({
              where: { id: importId },
              data: { processedRows, currentStage: `analyze:${file.originalName}` },
            });
          },
        });
        totalRows += result.rowCount;
      } else if (ext.endsWith(".xlsx")) {
        const result = await analyzeXlsxFile(importId, file.id, file.storedPath, {
          fileIndex,
          onProgress: async (delta) => {
            processedRows += delta;
            await prisma.import.update({
              where: { id: importId },
              data: { processedRows, currentStage: `analyze:${file.originalName}` },
            });
          },
          startSheetIndex:
            fileIndex === checkpoint.fileIndex ? checkpoint.sheetIndex : 0,
        });
        totalRows += result.rowCount;
      } else if (ext.endsWith(".xls")) {
        const result = await analyzeXlsFile(importId, file.id, file.storedPath);
        totalRows += result.rowCount;
        processedRows += result.rowCount;
      }

      await prisma.importFile.update({
        where: { id: file.id },
        data: { status: ImportFileStatus.ANALYZED },
      });

      await prisma.import.update({
        where: { id: importId },
        data: { totalRows, processedRows },
      });

      await saveCheckpoint(importId, {
        phase: "analyze",
        fileIndex: fileIndex + 1,
        sheetIndex: 0,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Analysis failed";
      await prisma.import.update({
        where: { id: importId },
        data: { status: "FAILED", errorMessage: message },
      });
      await prisma.importFile.update({
        where: { id: file.id },
        data: { status: ImportFileStatus.FAILED, errorMessage: message },
      });
      throw error;
    }
  }

  await prisma.import.update({
    where: { id: importId },
    data: {
      status: "MAPPING",
      currentStage: "mapping",
      stageStartedAt: new Date(),
      checkpoint: Prisma.DbNull,
      processedRows: totalRows,
      totalRows,
    },
  });
}

async function saveCheckpoint(importId: string, checkpoint: AnalyzeCheckpoint) {
  await prisma.import.update({
    where: { id: importId },
    data: { checkpoint: checkpoint as unknown as Prisma.InputJsonValue },
  });
}

async function createSheetFromAnalysis(input: {
  importId: string;
  fileId: string;
  sheetName: string;
  headerRowIndex: number;
  headers: string[];
  rowCount: number;
  sampleRows: string[][];
  hiddenOrEmpty?: boolean;
}) {
  const headers = uniqueSheetHeaders(input.headers);
  const signature = buildHeaderSignature(headers);
  const template = await loadTemplateMapping(signature);
  const imp = await prisma.import.findUnique({
    where: { id: input.importId },
    select: { type: true },
  });
  let mapping: Record<string, MappingChoice>;
  if (imp?.type === "ORGANIZATIONS") {
    const { autoMapOrgHeaders } = await import(
      "@/modules/imports/org-import/mapping"
    );
    mapping = autoMapOrgHeaders(headers, template.mapping);
  } else {
    mapping = autoMapHeaders(headers, template.mapping);
  }

  await prisma.importSheet.upsert({
    where: {
      fileId_sheetName: {
        fileId: input.fileId,
        sheetName: input.sheetName,
      },
    },
    create: {
      fileId: input.fileId,
      sheetName: input.sheetName,
      headerRowIndex: input.headerRowIndex,
      headers,
      rowCount: input.rowCount,
      sampleRows: input.sampleRows.slice(0, 20),
      mapping,
      mappingOptions: template.mappingOptions ?? undefined,
      included: !input.hiddenOrEmpty && input.rowCount > 0,
      headerSignature: signature,
    },
    update: {
      headerRowIndex: input.headerRowIndex,
      headers,
      rowCount: input.rowCount,
      sampleRows: input.sampleRows.slice(0, 20),
      mapping,
      mappingOptions: template.mappingOptions ?? undefined,
      included: !input.hiddenOrEmpty && input.rowCount > 0,
      headerSignature: signature,
    },
  });
}

export async function tryRefreshImportRowTotals(importId: string) {
  const sheets = await prisma.importSheet.findMany({
    where: { included: true, file: { importId } },
    select: { rowCount: true },
  });
  const totalRows = sheets.reduce((s, r) => s + r.rowCount, 0);
  await prisma.import.update({
    where: { id: importId },
    data: { totalRows },
  });
}

export async function runAnalyzeImportFile(
  importId: string,
  fileId: string,
): Promise<void> {
  shutdownRequested = false;
  const file = await prisma.importFile.findFirst({
    where: { id: fileId, importId },
  });
  if (!file?.storedPath) return;
  if (file.status === ImportFileStatus.ANALYZED) return;

  const ext = file.originalName.toLowerCase();
  try {
    if (ext.endsWith(".csv")) {
      await analyzeCsvFile(importId, file.id, file.storedPath, {
        fileName: file.originalName,
        fileIndex: 0,
        rowOffset: 0,
        onProgress: async (delta) => {
          await prisma.import.update({
            where: { id: importId },
            data: {
              currentStage: `analyze:${file.originalName}`,
              processedRows: { increment: delta },
            },
          });
        },
      });
    } else if (ext.endsWith(".xlsx")) {
      await analyzeXlsxFile(importId, file.id, file.storedPath, {
        fileIndex: 0,
        onProgress: async (delta) => {
          await prisma.import.update({
            where: { id: importId },
            data: {
              currentStage: `analyze:${file.originalName}`,
              processedRows: { increment: delta },
            },
          });
        },
        startSheetIndex: 0,
      });
    } else if (ext.endsWith(".xls")) {
      await analyzeXlsFile(importId, file.id, file.storedPath);
    } else {
      throw new Error("Unsupported file type for analysis");
    }

    await prisma.importFile.update({
      where: { id: fileId },
      data: { status: ImportFileStatus.ANALYZED, errorMessage: null },
    });
    await syncSheetMappingGroups(importId);
    await tryRefreshImportRowTotals(importId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analysis failed";
    await prisma.importFile.update({
      where: { id: fileId },
      data: { status: ImportFileStatus.FAILED, errorMessage: message },
    });
    throw error;
  }
}

async function analyzeCsvFile(
  importId: string,
  fileId: string,
  storedPath: string,
  opts: {
    fileName: string;
    fileIndex: number;
    rowOffset: number;
    onProgress: (delta: number) => Promise<void>;
  },
): Promise<{ rowCount: number }> {
  const buffer = await readFirstBytes(storedPath, 64 * 1024);
  const detected = chardet.detect(buffer) ?? "UTF-8";
  const encoding = normalizeEncoding(detected);

  await prisma.importFile.update({
    where: { id: fileId },
    data: { encoding },
  });

  const delimiter = detectDelimiter(buffer.toString("latin1"));

  const previewRows: string[][] = [];
  let headerRowIndex = 0;
  let headers: string[] = [];
  let rowCount = 0;
  const sampleRows: string[][] = [];
  let lineNumber = 0;
  let headerReady = false;

  const stream = decodeFileStream(storedPath, encoding);

  const parser = parse({
    delimiter,
    relax_column_count: true,
    skip_empty_lines: false,
  });
  stream.pipe(parser);

  for await (const record of parser) {
    if (shutdownRequested) {
      await saveCheckpoint(importId, {
        phase: "analyze",
        fileIndex: opts.fileIndex,
        sheetIndex: 0,
        rowOffset: lineNumber,
      });
      break;
    }

    const row = (record as string[]).map((c) => String(c ?? ""));
    lineNumber++;

    if (lineNumber <= opts.rowOffset) {
      continue;
    }

    if (!headerReady) {
      previewRows.push(row);
      if (previewRows.length < 20) {
        continue;
      }
      headerRowIndex = detectHeaderRowIndex(previewRows);
      headers = previewRows[headerRowIndex] ?? [];
      headerReady = true;
      for (let i = headerRowIndex + 1; i < previewRows.length; i++) {
        const previewRow = previewRows[i] ?? [];
        if (rowIsBlank(previewRow)) continue;
        rowCount++;
        if (sampleRows.length < 20) sampleRows.push(previewRow);
      }
      continue;
    }

    if (rowIsBlank(row)) continue;

    rowCount++;
    if (sampleRows.length < 20) {
      sampleRows.push(row);
    }

    if (rowCount % 5000 === 0) {
      await opts.onProgress(5000);
      await saveCheckpoint(importId, {
        phase: "analyze",
        fileIndex: opts.fileIndex,
        sheetIndex: 0,
        rowOffset: lineNumber,
      });
    }
  }

  if (!headerReady && previewRows.length) {
    headerRowIndex = detectHeaderRowIndex(previewRows);
    headers = previewRows[headerRowIndex] ?? [];
  }

  await createSheetFromAnalysis({
    importId,
    fileId,
    sheetName: sheetNameFromCsv(opts.fileName),
    headerRowIndex,
    headers,
    rowCount,
    sampleRows,
  });

  return { rowCount };
}

async function analyzeXlsxFile(
  importId: string,
  fileId: string,
  storedPath: string,
  opts: {
    fileIndex: number;
    startSheetIndex: number;
    onProgress: (delta: number) => Promise<void>;
  },
): Promise<{ rowCount: number }> {
  let total = 0;
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(storedPath, {
    entries: "emit",
  });

  let sheetIndex = -1;
  for await (const worksheetReader of reader) {
    sheetIndex++;
    if (sheetIndex < opts.startSheetIndex) {
      continue;
    }

    if (shutdownRequested) {
      await saveCheckpoint(importId, {
        phase: "analyze",
        fileIndex: opts.fileIndex,
        sheetIndex,
      });
      break;
    }

    const sheetName =
      (worksheetReader as { name?: string }).name || `Sheet${sheetIndex + 1}`;
    const state = worksheetReader as { hidden?: string; state?: string };
    const hidden =
      state.state === "hidden" ||
      state.state === "veryHidden" ||
      state.hidden === "1";

    const preview: string[][] = [];
    let rowCount = 0;
    const sampleRows: string[][] = [];
    let headerRowIndex = 0;
    let headers: string[] = [];
    let headerReady = false;

    for await (const row of worksheetReader) {
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        values[col - 1] = String(cell.text ?? "").trim();
      });

      if (!headerReady) {
        preview.push(values);
        if (preview.length < 20) continue;
        headerRowIndex = detectHeaderRowIndex(preview);
        headers = preview[headerRowIndex] ?? [];
        headerReady = true;
        for (let i = headerRowIndex + 1; i < preview.length; i++) {
          const previewRow = preview[i] ?? [];
          if (rowIsBlank(previewRow)) continue;
          rowCount++;
          if (sampleRows.length < 20) sampleRows.push(previewRow);
        }
        continue;
      }

      if (rowIsBlank(values)) continue;
      rowCount++;
      if (sampleRows.length < 20) sampleRows.push(values);

      if (rowCount % 5000 === 0) {
        await opts.onProgress(5000);
        await saveCheckpoint(importId, {
          phase: "analyze",
          fileIndex: opts.fileIndex,
          sheetIndex,
        });
      }
    }

    if (!headerReady && preview.length) {
      headerRowIndex = detectHeaderRowIndex(preview);
      headers = preview[headerRowIndex] ?? [];
    }

    await createSheetFromAnalysis({
      importId,
      fileId,
      sheetName,
      headerRowIndex,
      headers,
      rowCount,
      sampleRows,
      hiddenOrEmpty: hidden || rowCount === 0,
    });

    total += rowCount;
  }

  return { rowCount: total };
}

async function analyzeXlsFile(
  importId: string,
  fileId: string,
  storedPath: string,
): Promise<{ rowCount: number }> {
  const workbook = XLSX.readFile(storedPath, { cellDates: false });
  let total = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]!;
    const ref = sheet["!ref"];
    const hidden = workbook.Workbook?.Sheets?.find((s) => s.name === sheetName)
      ?.Hidden;

    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      defval: "",
    }) as string[][];

    const preview = rows.slice(0, 20).map((r) => r.map(String));
    const headerRowIndex = detectHeaderRowIndex(preview);
    const headers = preview[headerRowIndex] ?? [];

    let rowCount = 0;
    const sampleRows: string[][] = [];

    for (let i = headerRowIndex + 1; i < rows.length; i++) {
      const row = (rows[i] ?? []).map(String);
      if (rowIsBlank(row)) continue;
      rowCount++;
      if (sampleRows.length < 20) sampleRows.push(row);
    }

    const isHidden = hidden === 1 || hidden === 2;
    await createSheetFromAnalysis({
      importId,
      fileId,
      sheetName,
      headerRowIndex,
      headers,
      rowCount,
      sampleRows,
      hiddenOrEmpty: isHidden || rowCount === 0 || !ref,
    });

    total += rowCount;
  }

  return { rowCount: total };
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