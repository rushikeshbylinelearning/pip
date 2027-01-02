import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { runBulkProspectAction } from "@/modules/prospects/bulk-prospects";
import type { ProspectGridFilter } from "@/modules/prospects/grid-types";
import { ProspectStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

const filterSchema = z.object({
  q: z.string().optional(),
  status: z.nativeEnum(ProspectStatus).optional(),
  organizationId: z.string().uuid().optional(),
  assignedToId: z.string().uuid().optional(),
  emailStatus: z.string().optional(),
  campaignId: z.string().uuid().optional(),
  importId: z.string().uuid().optional(),
  sortModel: z.array(z.any()).optional(),
  filterModel: z.record(z.string(), z.any()).optional(),
});

const bodySchema = z.object({
  ids: z.array(z.string().uuid()).max(1000).optional(),
  filter: filterSchema.optional(),
  action: z.enum([
    "assign",
    "set_status",
    "add_campaign",
    "soft_delete",
    "cell_updates",
  ]),
  value: z.string().optional(),
  updates: z
    .array(
      z.object({
        id: z.string().uuid(),
        version: z.number().int(),
        field: z.string(),
        value: z.unknown(),
      }),
    )
    .max(500)
    .optional(),
});

export async function POST(request: Request) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_EDIT);
  if (auth.response) return auth.response;
  const session = auth.session;

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (
    parsed.data.action !== "cell_updates" &&
    !parsed.data.ids?.length &&
    !parsed.data.filter
  ) {
    return NextResponse.json(
      { error: "Provide ids or filter" },
      { status: 400 },
    );
  }

  const result = await runBulkProspectAction(session, {
    ids: parsed.data.ids,
    filter: parsed.data.filter as ProspectGridFilter | undefined,
    action: parsed.data.action,
    value: parsed.data.value,
    updates: parsed.data.updates,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, matchCount: result.matchCount },
      { status: 400 },
    );
  }

  return NextResponse.json({
    updated: result.updated,
    skipped: "skipped" in result ? result.skipped : undefined,
  });
}