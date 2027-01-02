import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { getProspectGridRowById } from "@/modules/prospects/grid-query";
import { patchProspect } from "@/modules/prospects/patch-prospect";
import type { ProspectPatchChanges } from "@/modules/prospects/grid-types";
import { ProspectStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

const patchSchema = z.object({
  version: z.number().int().min(1),
  changes: z
    .object({
      firstName: z.string().min(1).max(200).optional(),
      lastName: z.string().min(1).max(200).optional(),
      title: z.string().max(500).nullable().optional(),
      location: z.string().max(500).nullable().optional(),
      status: z.nativeEnum(ProspectStatus).optional(),
      notes: z.string().max(10_000).nullable().optional(),
      organizationId: z.string().uuid().nullable().optional(),
      newOrganizationName: z.string().min(1).max(300).nullable().optional(),
      assignedToId: z.string().uuid().nullable().optional(),
    })
    .refine((c) => Object.keys(c).length > 0, { message: "No changes" }),
});

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_VIEW);
  if (auth.response) return auth.response;
  const session = auth.session;

  const { id } = await params;
  const row = await getProspectGridRowById(session, id);
  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ row });
}

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.PROSPECTS_EDIT);
  if (auth.response) return auth.response;
  const session = auth.session;

  const { id } = await params;
  const json = await request.json();
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const result = await patchProspect(
    session,
    id,
    parsed.data.version,
    parsed.data.changes as ProspectPatchChanges,
  );

  if (!result.ok) {
    if (result.error === "VERSION_CONFLICT") {
      return NextResponse.json(
        { error: "VERSION_CONFLICT", row: result.row ?? null },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ row: result.row });
}