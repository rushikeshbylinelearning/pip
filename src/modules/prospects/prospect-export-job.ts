import { prisma } from "@/lib/db";
import path from "node:path";
import type { SessionUser } from "@/lib/auth";
import {
  exportsDir,
  writeCsvExport,
  writeXlsxExport,
  auditExport,
  type ProspectExportRequest,
} from "./export-service";

export async function runProspectExportJob(payload: {
  exportId: string;
  backgroundJobId?: string;
  session: SessionUser;
  request: ProspectExportRequest;
  ids?: string[];
  filter?: ProspectExportRequest["filter"];
}): Promise<void> {
  const exp = await prisma.prospectExport.update({
    where: { id: payload.exportId },
    data: { status: "RUNNING" },
  });

  const dir = await exportsDir();
  const ext = payload.request.format === "XLSX" ? "xlsx" : "csv";
  const filePath = path.join(dir, `${exp.id}.${ext}`);

  const onProgress = payload.backgroundJobId
    ? async (processed: number) => {
        await prisma.backgroundJob.update({
          where: { id: payload.backgroundJobId },
          data: { processed, status: "RUNNING" },
        });
      }
    : undefined;

  try {
    const rowCount =
      payload.request.format === "XLSX"
        ? await writeXlsxExport(
            payload.session,
            payload.request,
            filePath,
            { ids: payload.ids, filter: payload.filter },
            onProgress,
          )
        : await writeCsvExport(
            payload.session,
            payload.request,
            filePath,
            { ids: payload.ids, filter: payload.filter },
            onProgress,
          );

    await prisma.prospectExport.update({
      where: { id: payload.exportId },
      data: {
        status: "COMPLETED",
        rowCount,
        filePath,
        completedAt: new Date(),
      },
    });

    await auditExport(
      payload.session.id,
      payload.request.filterSummary,
      rowCount,
      payload.request.format,
    );

    if (payload.backgroundJobId) {
      await prisma.backgroundJob.update({
        where: { id: payload.backgroundJobId },
        data: { status: "COMPLETED", processed: rowCount },
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.prospectExport.update({
      where: { id: payload.exportId },
      data: {
        status: "FAILED",
        errorMessage: message.slice(0, 2000),
      },
    });
    if (payload.backgroundJobId) {
      await prisma.backgroundJob.update({
        where: { id: payload.backgroundJobId },
        data: { status: "FAILED" },
      });
    }
    throw error;
  }
}

export async function resumeStalledProspectExports(): Promise<void> {
  const { enqueue, JOB_PROSPECT_EXPORT } = await import("@/lib/queue");
  const stalled = await prisma.prospectExport.findMany({
    where: { status: { in: ["PENDING", "RUNNING"] } },
    take: 20,
  });
  for (const exp of stalled) {
    if (exp.status === "RUNNING") {
      await prisma.prospectExport.update({
        where: { id: exp.id },
        data: { status: "PENDING" },
      });
    }
    const options = (exp.options ?? {}) as Record<string, unknown>;
    const session = await prisma.user.findUnique({
      where: { id: exp.userId },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!session) continue;

    const request = {
      format: exp.format,
      scope: (options.scope as ProspectExportRequest["scope"]) ?? "filter",
      columnIds: (options.columnIds as string[]) ?? [],
      includeAllEmails: Boolean(options.includeAllEmails),
      includeLastActivitySummary: Boolean(options.includeLastActivitySummary),
      dateFormat: (options.dateFormat as "iso" | "excel") ?? "excel",
      filterSummary: (exp.filterSummary ?? {}) as Record<string, unknown>,
    } satisfies ProspectExportRequest;

    await enqueue(
      JOB_PROSPECT_EXPORT,
      {
        exportId: exp.id,
        backgroundJobId: exp.backgroundJobId ?? undefined,
        session,
        request,
        ids: options.ids as string[] | undefined,
        filter: options.filter as ProspectExportRequest["filter"],
      },
      { singletonKey: `export-${exp.id}` },
    );
  }
}