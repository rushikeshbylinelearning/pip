import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { ProspectExportFormat } from "@prisma/client";
import { createReadStream } from "node:fs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { startProspectExport } from "@/modules/prospects/start-export";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { ProspectStatus } from "@prisma/client";

const filterSchema = z.object({
  q: z.string().optional(),
  status: z.nativeEnum(ProspectStatus).optional(),
  organizationId: z.string().uuid().optional(),
  assignedToId: z.string().uuid().optional(),
  previouslyAssignedToId: z.string().uuid().optional(),
  emailStatus: z.string().optional(),
  campaignId: z.string().uuid().optional(),
  importId: z.string().uuid().optional(),
  noActivityDays: z.coerce.number().optional(),
  sortModel: z.array(z.any()).optional(),
  filterModel: z.record(z.string(), z.any()).optional(),
});

const bodySchema = z.object({
  format: z.nativeEnum(ProspectExportFormat),
  scope: z.enum(["selection", "filter", "view"]),
  ids: z.array(z.string().uuid()).optional(),
  filter: filterSchema.optional(),
  columnIds: z.array(z.string()).min(1),
  includeAllEmails: z.boolean(),
  includeLastActivitySummary: z.boolean(),
  dateFormat: z.enum(["iso", "excel"]),
  filterSummary: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_EXPORT);
  if (auth.response) return auth.response;
  const session = auth.session;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const filterSummary = parsed.data.filterSummary ?? {
    scope: parsed.data.scope,
    format: parsed.data.format,
  };

  const exportRequest = {
    format: parsed.data.format,
    scope: parsed.data.scope,
    ids: parsed.data.ids,
    filter: parsed.data.filter as ProspectGridFilter | undefined,
    columnIds: parsed.data.columnIds,
    includeAllEmails: parsed.data.includeAllEmails,
    includeLastActivitySummary: parsed.data.includeLastActivitySummary,
    dateFormat: parsed.data.dateFormat,
    filterSummary,
  };

  try {
    const result = await startProspectExport(session, exportRequest);
    if (result.mode === "async") {
      return NextResponse.json({
        mode: "async",
        exportId: result.exportId,
        backgroundJobId: result.backgroundJobId,
        rowCount: result.rowCount,
        downloadUrl: `/api/prospects/exports/${result.exportId}/download`,
      });
    }

    const contentType =
      result.format === "XLSX"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "text/csv; charset=utf-8";

    const stream = createReadStream(result.filePath);
    return new Response(stream as unknown as ReadableStream, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "X-Export-Id": result.exportId,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Export failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}