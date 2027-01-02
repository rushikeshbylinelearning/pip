import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { getImportById } from "@/modules/imports/service";
import { serializeImport } from "@/modules/imports/serialize";
import type { ImportConflictRules } from "@/modules/imports/staging/types";
import { NextResponse } from "next/server";
import { z } from "zod";

const patchSchema = z.object({
  conflictRules: z.record(z.string(), z.string()).optional(),
  defaultAssignedToId: z.string().uuid().nullable().optional(),
  defaultCampaignId: z.string().uuid().nullable().optional(),
  enrichAfterImport: z.boolean().optional(),
  orgImportOptions: z
    .object({
      linkProspectsByDomain: z.boolean().optional(),
      relearnPatterns: z.boolean().optional(),
    })
    .optional(),
  bulkResolution: z
    .object({
      field: z.string(),
      choice: z.enum(["existing", "incoming"]),
    })
    .optional(),
  rowResolution: z
    .object({
      rowId: z.string(),
      field: z.string(),
      choice: z.enum(["existing", "incoming"]),
    })
    .optional(),
  rowResolutions: z
    .array(
      z.object({
        rowId: z.string(),
        resolution: z.object({ action: z.enum(["merge", "create", "skip"]) }),
      }),
    )
    .optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id } = await params;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const data: Parameters<typeof prisma.import.update>[0]["data"] = {};
  if (parsed.data.conflictRules) {
    data.conflictRules = parsed.data.conflictRules as ImportConflictRules;
  }
  if (parsed.data.defaultAssignedToId !== undefined) {
    data.defaultAssignedToId = parsed.data.defaultAssignedToId;
  }
  if (parsed.data.defaultCampaignId !== undefined) {
    data.defaultCampaignId = parsed.data.defaultCampaignId;
  }
  if (parsed.data.enrichAfterImport !== undefined) {
    data.enrichAfterImport = parsed.data.enrichAfterImport;
  }
  if (parsed.data.orgImportOptions) {
    data.orgImportOptions = parsed.data.orgImportOptions as Prisma.InputJsonValue;
  }

  if (Object.keys(data).length) {
    await prisma.import.update({ where: { id }, data });
  }

  if (parsed.data.bulkResolution) {
    const { field, choice } = parsed.data.bulkResolution;
    const rows = await prisma.importStagingRow.findMany({
      where: {
        importId: id,
        status: "MATCH_EXISTING",
        conflicts: { not: Prisma.DbNull },
      },
      select: { id: true, resolution: true, conflicts: true },
    });
    for (const row of rows) {
      const conflicts = row.conflicts as { field: string }[] | null;
      if (!conflicts?.some((c) => c.field === field)) continue;
      const resolution = (row.resolution ?? {}) as Record<string, string>;
      resolution[field] = choice;
      await prisma.importStagingRow.update({
        where: { id: row.id },
        data: { resolution },
      });
    }
  }

  if (parsed.data.rowResolutions?.length) {
    for (const item of parsed.data.rowResolutions) {
      const rowId = BigInt(item.rowId);
      await prisma.importStagingRow.updateMany({
        where: { id: rowId, importId: id, status: "POSSIBLE_DUPLICATE" },
        data: { resolution: item.resolution },
      });
    }
  }

  if (parsed.data.rowResolution) {
    const rowId = BigInt(parsed.data.rowResolution.rowId);
    const row = await prisma.importStagingRow.findFirst({
      where: { id: rowId, importId: id },
    });
    if (row) {
      const resolution = (row.resolution ?? {}) as Record<string, string>;
      resolution[parsed.data.rowResolution.field] =
        parsed.data.rowResolution.choice;
      await prisma.importStagingRow.update({
        where: { id: rowId },
        data: { resolution },
      });
    }
  }

  const imp = await getImportById(id);
  return NextResponse.json({ import: imp ? serializeImport(imp) : null });
}