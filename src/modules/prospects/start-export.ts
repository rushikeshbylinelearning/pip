import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { enqueue, JOB_PROSPECT_EXPORT } from "@/lib/queue";
import { ProspectExportFormat } from "@prisma/client";
import { createReadStream } from "node:fs";
import path from "node:path";
import {
  SYNC_EXPORT_MAX,
  auditExport,
  exportsDir,
  resolveExportIds,
  writeCsvExport,
  writeXlsxExport,
  type ProspectExportRequest,
} from "./export-service";

const EXPORT_TTL_DAYS = 7;

export async function startProspectExport(
  session: SessionUser,
  request: ProspectExportRequest,
): Promise<
  | {
      mode: "async";
      exportId: string;
      backgroundJobId: string;
      rowCount: number;
    }
  | {
      mode: "sync";
      exportId: string;
      filePath: string;
      filename: string;
      rowCount: number;
      format: ProspectExportFormat;
    }
> {
  const resolved = await resolveExportIds(session, request);
  if (resolved.count === 0) {
    throw new Error("No rows match this export.");
  }

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + EXPORT_TTL_DAYS);

  const filterSummary = request.filterSummary;

  if (resolved.count > SYNC_EXPORT_MAX) {
    const bg = await prisma.backgroundJob.create({
      data: {
        type: "prospect-export",
        status: "PENDING",
        total: resolved.count,
        processed: 0,
        payload: { format: request.format, userId: session.id },
      },
    });

    const exp = await prisma.prospectExport.create({
      data: {
        userId: session.id,
        format: request.format,
        filterSummary: filterSummary as object,
        options: {
          columnIds: request.columnIds,
          includeAllEmails: request.includeAllEmails,
          includeLastActivitySummary: request.includeLastActivitySummary,
          dateFormat: request.dateFormat,
          scope: request.scope,
          ids: resolved.ids,
          filter: resolved.filter,
        },
        expiresAt,
        backgroundJobId: bg.id,
        rowCount: resolved.count,
      },
    });

    await enqueue(
      JOB_PROSPECT_EXPORT,
      {
        exportId: exp.id,
        backgroundJobId: bg.id,
        userId: session.id,
        request,
        ids: resolved.ids,
        filter: resolved.filter,
      },
      { singletonKey: `export-${exp.id}` },
    );

    return {
      mode: "async",
      exportId: exp.id,
      backgroundJobId: bg.id,
      rowCount: resolved.count,
    };
  }

  const dir = await exportsDir();
  const ext = request.format === "XLSX" ? "xlsx" : "csv";
  const exp = await prisma.prospectExport.create({
    data: {
      userId: session.id,
      format: request.format,
      status: "RUNNING",
      filterSummary: filterSummary as object,
      options: request as object,
      expiresAt,
    },
  });
  const filePath = path.join(dir, `${exp.id}.${ext}`);
  const filterOrIds = { ids: resolved.ids, filter: resolved.filter };

  const rowCount =
    request.format === "XLSX"
      ? await writeXlsxExport(session, request, filePath, filterOrIds)
      : await writeCsvExport(session, request, filePath, filterOrIds);

  await prisma.prospectExport.update({
    where: { id: exp.id },
    data: { status: "COMPLETED", rowCount, filePath, completedAt: new Date() },
  });

  await auditExport(session.id, filterSummary, rowCount, request.format);

  const stamp = new Date().toISOString().slice(0, 10);
  return {
    mode: "sync",
    exportId: exp.id,
    filePath,
    filename: `prospects-${stamp}.${ext}`,
    rowCount,
    format: request.format,
  };
}

export async function readExportDownload(
  exportId: string,
  userId: string,
  isAdmin: boolean,
): Promise<{ stream: ReturnType<typeof createReadStream>; filename: string; format: ProspectExportFormat } | null> {
  const exp = await prisma.prospectExport.findUnique({ where: { id: exportId } });
  if (!exp || exp.status !== "COMPLETED" || !exp.filePath) return null;
  if (exp.userId !== userId && !isAdmin) return null;
  if (exp.expiresAt < new Date()) return null;

  const ext = exp.format === "XLSX" ? "xlsx" : "csv";
  const filename = `prospects-export-${exportId.slice(0, 8)}.${ext}`;
  return { stream: createReadStream(exp.filePath), filename, format: exp.format };
}
