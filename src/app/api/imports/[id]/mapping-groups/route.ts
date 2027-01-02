import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import {
  applyMappingToGroup,
  listMappingGroups,
  syncSheetMappingGroups,
} from "@/modules/imports/mapping-groups";
import type { MappingChoice } from "@/modules/prospects/import";
import { NextResponse } from "next/server";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_VIEW);
  if (auth.response) return auth.response;
  const { id } = await params;
  await syncSheetMappingGroups(id);
  const groups = await listMappingGroups(id);
  return NextResponse.json({ groups });
}

const patchSchema = z.object({
  groupId: z.string().uuid(),
  mapping: z.record(z.string(), z.string()),
  mappingOptions: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;
  const { id } = await params;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const updated = await applyMappingToGroup(id, parsed.data.groupId, {
    mapping: parsed.data.mapping as Record<string, MappingChoice>,
    mappingOptions: parsed.data.mappingOptions,
  });
  return NextResponse.json({ updated });
}