import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { prisma } from "@/lib/db";
import { runAnalyzeImportFile } from "@/modules/imports/analyze-runner";
import { discoverDataFiles } from "@/modules/imports/folder-import/discover-files";
import {
  buildMappingOptions,
  classifyImportSheet,
  ensureNoIgnoreMapping,
  loadWorkbookHiddenSheets,
} from "@/modules/imports/folder-import/sheet-selection";
import {
  collectReportData,
  sheetMappingDisplay,
  writeImportReports,
  type FileSheetReport,
} from "@/modules/imports/folder-import/report";
import {
  ingestLocalImportFile,
  relativeImportFileName,
} from "@/modules/imports/local-file-ingest";
import {
  applyMappingToGroup,
  syncSheetMappingGroups,
} from "@/modules/imports/mapping-groups";
import {
  createImport,
  prepareAndRunCommitImport,
  prepareAndRunValidateImport,
} from "@/modules/imports/service";
import type { MappingChoice } from "@/modules/prospects/import";
import { ImportFileStatus } from "@prisma/client";

export type FolderImportMode = "dry-run" | "commit";

export type FolderImportResult = {
  importId: string;
  reportPaths?: { mdPath: string; csvPath: string };
  summary: string;
};

/** Forward slashes — safe for import names and DB matching (no `startsWith` backslash escapes). */
export function normalizedFolderLabel(folderPath: string): string {
  return path.resolve(folderPath).split(path.sep).join("/");
}

function importNameForFolder(folderPath: string): string {
  const date = new Date().toISOString().slice(0, 10);
  return `Folder import – ${normalizedFolderLabel(folderPath)} – ${date}`;
}

function importNameMatchesFolder(importName: string, folderPath: string): boolean {
  const label = normalizedFolderLabel(folderPath);
  const legacy = path.resolve(folderPath);
  return (
    importName.startsWith(`Folder import – ${label} –`) ||
    importName.startsWith(`Folder import – ${legacy} –`)
  );
}

export async function findResumableFolderImport(
  folderPath: string,
  importId?: string,
): Promise<string | null> {
  const statuses = ["REVIEW", "IMPORTING", "PAUSED"] as const;

  if (importId) {
    const row = await prisma.import.findFirst({
      where: { id: importId, status: { in: [...statuses] } },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  // Prisma `startsWith` on Windows paths breaks in Postgres (`\` is LIKE escape).
  const rows = await prisma.import.findMany({
    where: { status: { in: [...statuses] } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, name: true },
  });
  const hit = rows.find((r) => importNameMatchesFolder(r.name, folderPath));
  return hit?.id ?? null;
}

async function resolveScriptUserId(): Promise<string> {
  const fromEnv = process.env.FOLDER_IMPORT_USER_ID?.trim();
  if (fromEnv) {
    const u = await prisma.user.findUnique({ where: { id: fromEnv } });
    if (u?.active) return u.id;
    throw new Error(`FOLDER_IMPORT_USER_ID not found or inactive: ${fromEnv}`);
  }
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", active: true },
    orderBy: { createdAt: "asc" },
  });
  if (!admin) {
    throw new Error(
      "No active admin user. Set FOLDER_IMPORT_USER_ID or run create-admin.",
    );
  }
  return admin.id;
}

function databaseHost(): string | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  try {
    return new URL(url.replace(/^postgres(ql)?:\/\//, "http://")).hostname;
  } catch {
    return url;
  }
}

async function confirmRemoteCommit(host: string): Promise<void> {
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  if (local) return;
  console.log(`\n⚠ DATABASE_URL host: ${host}`);
  console.log("Commit will write to this database.");
  const rl = createInterface({ input, output });
  const answer = await rl.question('Type "yes" to continue with --commit: ');
  rl.close();
  if (answer.trim().toLowerCase() !== "yes") {
    throw new Error("Commit aborted by user");
  }
}

async function applySheetSelection(importId: string): Promise<FileSheetReport[]> {
  const files = await prisma.importFile.findMany({
    where: { importId, status: ImportFileStatus.ANALYZED },
    include: { sheets: true },
    orderBy: { createdAt: "asc" },
  });

  const perFile: FileSheetReport[] = [];

  for (const file of files) {
    const hiddenMap = file.storedPath
      ? await loadWorkbookHiddenSheets(file.storedPath, file.originalName)
      : new Map<string, boolean>();

    const sheetReports: FileSheetReport["sheets"] = [];

    for (const sheet of file.sheets) {
      const mapping = ensureNoIgnoreMapping(
        (sheet.mapping ?? {}) as Record<string, MappingChoice>,
      );
      const disposition = classifyImportSheet({
        sheetName: sheet.sheetName,
        rowCount: sheet.rowCount,
        mapping,
        hidden: hiddenMap.get(sheet.sheetName) ?? false,
      });

      const mappingOptions = buildMappingOptions({
        fileLabel: file.originalName,
        sheetName: sheet.sheetName,
        mapping,
      });

      const included = disposition.kind === "include";
      await prisma.importSheet.update({
        where: { id: sheet.id },
        data: {
          mapping,
          mappingOptions,
          included,
        },
      });

      const display =
        disposition.kind === "include"
          ? sheetMappingDisplay(mapping)
          : undefined;

      sheetReports.push({
        name: sheet.sheetName,
        disposition: disposition.kind,
        reason:
          disposition.kind !== "include" ? disposition.reason : undefined,
        headerRowIndex: sheet.headerRowIndex,
        rowCount: sheet.rowCount,
        mapping: display?.mapping,
        extraColumns: display?.extraColumns,
      });
    }

    perFile.push({ file: file.originalName, sheets: sheetReports });
  }

  await syncSheetMappingGroups(importId);

  const grouped = await prisma.importSheet.findMany({
    where: { included: true, mappingGroupId: { not: null }, file: { importId } },
    orderBy: { createdAt: "asc" },
  });

  const byGroup = new Map<string, typeof grouped>();
  for (const s of grouped) {
    if (!s.mappingGroupId) continue;
    const list = byGroup.get(s.mappingGroupId) ?? [];
    list.push(s);
    byGroup.set(s.mappingGroupId, list);
  }

  for (const [groupId, sheets] of byGroup) {
    const canonical = sheets[0]!;
    await applyMappingToGroup(importId, groupId, {
      mapping: canonical.mapping as Record<string, MappingChoice>,
      mappingOptions: (canonical.mappingOptions as object) ?? undefined,
    });
  }

  return perFile;
}

async function runIngestAndAnalyze(
  importId: string,
  folderPath: string,
  discovery: Awaited<ReturnType<typeof discoverDataFiles>>,
): Promise<void> {
  let fileIndex = 0;
  const total = discovery.files.length;
  const started = Date.now();

  for (const file of discovery.files) {
    fileIndex++;
    const t0 = Date.now();
    console.log(
      `[${fileIndex}/${total}] Ingest ${file.relativePath} …`,
    );
    const ingested = await ingestLocalImportFile({
      importId,
      absoluteSourcePath: file.absolutePath,
      originalName: relativeImportFileName(folderPath, file.absolutePath),
    });
    if (!ingested.ok) {
      console.log(`  skipped (duplicate in batch)`);
      continue;
    }

    console.log(`  analyze …`);
    await prisma.import.update({
      where: { id: importId },
      data: {
        status: "ANALYZING",
        currentStage: `analyze:${file.relativePath}`,
      },
    });
    await runAnalyzeImportFile(importId, ingested.fileId);
    const elapsed = (Date.now() - t0) / 1000;
    const sheets = await prisma.importSheet.count({
      where: { fileId: ingested.fileId },
    });
    const rows = await prisma.importSheet.aggregate({
      where: { fileId: ingested.fileId },
      _sum: { rowCount: true },
    });
    const rowSum = rows._sum.rowCount ?? 0;
    const rate = elapsed > 0 ? rowSum / elapsed : 0;
  console.log(
      `  done in ${elapsed.toFixed(1)}s — ${sheets} sheet(s), ${rowSum} rows (${rate.toFixed(0)} rows/s)`,
    );
  }

  const elapsedAll = (Date.now() - started) / 1000;
  console.log(`Ingest + analyze finished in ${elapsedAll.toFixed(1)}s`);
}

export async function runFolderImport(options: {
  folderPath: string;
  mode: FolderImportMode;
  importId?: string;
}): Promise<FolderImportResult> {
  const folderPath = path.resolve(options.folderPath);
  const mode = options.mode;

  if (mode === "commit") {
    const host = databaseHost();
    if (host) await confirmRemoteCommit(host);

    const existingId = await findResumableFolderImport(
      folderPath,
      options.importId,
    );
    if (!existingId) {
      throw new Error(
        options.importId
          ? `Import ${options.importId} not found or not in REVIEW/IMPORTING/PAUSED.`
          : "No folder import in REVIEW/IMPORTING/PAUSED state. Run --dry-run first or pass --import-id <uuid>.",
      );
    }

    const imp = await prisma.import.findUnique({ where: { id: existingId } });
    if (imp?.status === "IMPORTING" || imp?.status === "PAUSED") {
      console.log(`Resuming commit for import ${existingId} …`);
      await prepareAndRunCommitImport(existingId);
    } else if (imp?.status === "REVIEW") {
      await prepareAndRunCommitImport(existingId);
    }

    const done = await prisma.import.findUnique({ where: { id: existingId } });
    return {
      importId: existingId,
      summary: [
        `Commit complete.`,
        `Import ID: ${existingId}`,
        `Status: ${done?.status}`,
        `NEW: ${done?.newCount ?? 0}, merges: ${done?.mergeCount ?? 0}, conflicts: ${done?.conflictCount ?? 0}`,
        `App: /imports/${existingId}`,
      ].join("\n"),
    };
  }

  console.log(`Discovering files under ${folderPath} …`);
  const discovery = await discoverDataFiles(folderPath);
  console.log(
    `Found ${discovery.files.length} unique file(s); ${discovery.shaDuplicates.length} SHA duplicate(s) skipped`,
  );

  const userId = await resolveScriptUserId();
  const imp = await createImport(userId, importNameForFolder(folderPath));
  const importId = imp.id;
  console.log(`Created import ${importId}`);

  await runIngestAndAnalyze(importId, folderPath, discovery);

  await prisma.import.update({
    where: { id: importId },
    data: { status: "MAPPING", currentStage: "folder:sheet-selection" },
  });

  console.log("Applying sheet selection and mapping groups …");
  const perFile = await applySheetSelection(importId);

  const includedSheets = await prisma.importSheet.count({
    where: { included: true, file: { importId } },
  });
  if (includedSheets === 0) {
    throw new Error("No sheets qualified for import after selection rules");
  }

  console.log(`Validating ${includedSheets} sheet(s) …`);
  const v0 = Date.now();
  await prepareAndRunValidateImport(importId);
  const vElapsed = (Date.now() - v0) / 1000;
  console.log(`Validation finished in ${vElapsed.toFixed(1)}s`);

  const reportData = await collectReportData(
    importId,
    folderPath,
    discovery,
    perFile,
  );
  const reportPaths = await writeImportReports(reportData);

  const t = reportData.totals;
  const summary = [
    `Dry run complete (no commit).`,
    `Import ID: ${importId}`,
    `Reports: ${reportPaths.mdPath}, ${reportPaths.csvPath}`,
    ``,
    `Files: ${discovery.files.length} unique (${discovery.shaDuplicates.length} sha dupes skipped)`,
    `Rows read: ${t.rowsRead}`,
    `NEW: ${t.new} | Match existing: ${t.matchExisting} | Conflicts: ${t.conflicts}`,
    `Batch dupes: ${t.duplicateInImport} | Possible fuzzy: ${t.possibleDuplicate}`,
    `Skipped: ${t.skipped} | Warnings: ${t.warnings} | Errors: ${t.errors}`,
    ``,
    `Review: /imports/${importId}`,
  ].join("\n");

  return { importId, reportPaths, summary };
}