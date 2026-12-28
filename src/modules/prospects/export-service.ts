import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { getStorageRoot } from "@/lib/storage";
import ExcelJS from "exceljs";
import type { ProspectExportFormat } from "@prisma/client";
import {
  buildExportColumns,
  csvLine,
  type ExportRowContext,
} from "./export-columns";
import { countMatchingProspects, streamProspectExportRows } from "./grid-query";
import type { ProspectGridFilter } from "./grid-types";

export const SYNC_EXPORT_MAX = 50_000;
const XLSX_SHEET_MAX = 1_000_000;

export type ProspectExportRequest = {
  format: ProspectExportFormat;
  scope: "selection" | "filter" | "view";
  ids?: string[];
  filter?: ProspectGridFilter & {
    sortModel?: ProspectGridFilter["sortModel"];
    filterModel?: Record<string, unknown>;
  };
  columnIds: string[];
  includeAllEmails: boolean;
  includeLastActivitySummary: boolean;
  dateFormat: "iso" | "excel";
  filterSummary: Record<string, unknown>;
};

export async function resolveExportIds(
  session: SessionUser,
  req: ProspectExportRequest,
): Promise<{ ids?: string[]; filter?: ProspectExportRequest["filter"]; count: number }> {
  if (req.scope === "selection" && req.ids?.length) {
    return { ids: req.ids, count: req.ids.length };
  }
  const filter = req.filter ?? {};
  const count = await countMatchingProspects(session, filter);
  return { filter, count };
}

async function loadEmailExtras(
  prospectIds: string[],
  includeAll: boolean,
  includeActivity: boolean,
): Promise<
  Map<
    string,
    { emails: string[]; statuses: string[]; activity: string | null }
  >
> {
  const map = new Map<
    string,
    { emails: string[]; statuses: string[]; activity: string | null }
  >();
  if (!prospectIds.length) return map;

  if (includeAll) {
    const emails = await prisma.prospectEmail.findMany({
      where: { prospectId: { in: prospectIds } },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    for (const e of emails) {
      const cur = map.get(e.prospectId) ?? {
        emails: [],
        statuses: [],
        activity: null,
      };
      if (cur.emails.length < 5) {
        cur.emails.push(e.email);
        cur.statuses.push(e.status);
      }
      map.set(e.prospectId, cur);
    }
  }

  if (includeActivity) {
    const acts = await prisma.activity.findMany({
      where: { prospectId: { in: prospectIds } },
      orderBy: { occurredAt: "desc" },
      distinct: ["prospectId"],
    });
    for (const a of acts) {
      const cur = map.get(a.prospectId) ?? {
        emails: [],
        statuses: [],
        activity: null,
      };
      cur.activity =
        [a.type, a.subject, a.body].filter(Boolean).join(" — ").slice(0, 200) ||
        a.type;
      map.set(a.prospectId, cur);
    }
  }
  return map;
}

function ctxForRow(
  row: import("./grid-types").ProspectGridRow,
  extras: Map<string, { emails: string[]; statuses: string[]; activity: string | null }>,
  req: ProspectExportRequest,
): ExportRowContext {
  const ex = extras.get(row.id);
  const emails = ex?.emails.length
    ? ex.emails
    : row.email
      ? [row.email]
      : [];
  const emailStatuses = ex?.statuses.length
    ? ex.statuses
    : row.emailStatus
      ? [row.emailStatus]
      : [];
  return {
    row,
    emails,
    emailStatuses,
    lastActivitySummary: ex?.activity ?? null,
    customFields: (row.customFields ?? {}) as Record<string, unknown>,
    dateFormat: req.dateFormat,
  };
}

export async function writeCsvExport(
  session: SessionUser,
  req: ProspectExportRequest,
  outPath: string,
  filterOrIds: { ids?: string[]; filter?: ProspectExportRequest["filter"] },
  onProgress?: (processed: number) => Promise<void>,
): Promise<number> {
  const customDefs = await prisma.customFieldDef.findMany({
    where: { entity: "PROSPECT" },
    select: { key: true, label: true },
  });
  const columns = buildExportColumns(req.columnIds, customDefs);
  const ws = createWriteStream(outPath, { encoding: "utf8" });
  ws.write(csvLine(columns.map((c) => c.header)));

  let total = 0;
  const streamFilter = filterOrIds.filter ?? {};
  if (filterOrIds.ids?.length) {
    streamFilter.filterModel = {
      ...streamFilter.filterModel,
      id: { filterType: "set", values: filterOrIds.ids },
    } as typeof streamFilter.filterModel;
  }

  total = await streamProspectExportRows(
    session,
    streamFilter,
    2000,
    async (rows) => {
      const extras = await loadEmailExtras(
        rows.map((r) => r.id),
        req.includeAllEmails,
        req.includeLastActivitySummary,
      );
      for (const row of rows) {
        const ctx = ctxForRow(row, extras, req);
        ws.write(csvLine(columns.map((col) => col.getCsv(ctx))));
      }
    },
    onProgress,
  );
  await new Promise<void>((res, rej) => {
    ws.end(() => res());
    ws.on("error", rej);
  });
  return total;
}

export async function writeXlsxExport(
  session: SessionUser,
  req: ProspectExportRequest,
  outPath: string,
  filterOrIds: { ids?: string[]; filter?: ProspectExportRequest["filter"] },
  onProgress?: (processed: number) => Promise<void>,
): Promise<number> {
  const customDefs = await prisma.customFieldDef.findMany({
    where: { entity: "PROSPECT" },
    select: { key: true, label: true },
  });
  const columns = buildExportColumns(req.columnIds, customDefs);

  const stream = createWriteStream(outPath);
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: true,
  });

  let sheetIndex = 1;
  let sheet = workbook.addWorksheet(`Export ${sheetIndex}`);
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const header = sheet.addRow(columns.map((c) => c.header));
  header.font = { bold: true };
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length },
  };
  sheet.columns = columns.map((c) => ({
    width: c.width ?? Math.min(40, Math.max(10, c.header.length + 2)),
  }));

  let sheetRowCount = 0;
  let total = 0;

  const flushRow = (ctx: ExportRowContext) => {
    if (sheetRowCount >= XLSX_SHEET_MAX) {
      sheet.commit();
      sheetIndex++;
      sheet = workbook.addWorksheet(`Export ${sheetIndex}`);
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      const h = sheet.addRow(columns.map((c) => c.header));
      h.font = { bold: true };
      sheetRowCount = 0;
    }
    const values = columns.map((col) => {
      const raw = col.getCsv(ctx);
      if (col.id === "lastActivityAt" && ctx.row.lastActivityAt && req.dateFormat === "excel") {
        return new Date(ctx.row.lastActivityAt);
      }
      if (col.id === "sourceDate" && ctx.row.sourceDate) {
        return new Date(ctx.row.sourceDate);
      }
      if (col.id === "isAttendee" || col.id === "isPublisher") {
        const v = (ctx.row as Record<string, unknown>)[col.id];
        if (v == null) return "";
        return v ? "Yes" : "No";
      }
      return raw;
    });
    sheet.addRow(values).commit();
    sheetRowCount++;
    total++;
  };

  const streamFilter = filterOrIds.filter ?? {};
  if (filterOrIds.ids?.length) {
    streamFilter.filterModel = {
      ...streamFilter.filterModel,
      id: { filterType: "set", values: filterOrIds.ids },
    } as typeof streamFilter.filterModel;
  }

  await streamProspectExportRows(
    session,
    streamFilter,
    2000,
    async (rows) => {
      const extras = await loadEmailExtras(
        rows.map((r) => r.id),
        req.includeAllEmails,
        req.includeLastActivitySummary,
      );
      for (const row of rows) {
        flushRow(ctxForRow(row, extras, req));
      }
    },
    onProgress,
  );

  sheet.commit();
  await workbook.commit();
  await new Promise<void>((res, rej) => {
    stream.end(() => res());
    stream.on("error", rej);
  });
  return total;
}

export async function exportsDir(): Promise<string> {
  const dir = path.join(getStorageRoot(), "exports");
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function auditExport(
  userId: string,
  filterSummary: Record<string, unknown>,
  rowCount: number,
  format: string,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      userId,
      entityType: "Prospect",
      entityId: "export",
      action: "EXPORT",
      oldValues: {},
      newValues: { filterSummary, rowCount, format } as object,
    },
  });
}