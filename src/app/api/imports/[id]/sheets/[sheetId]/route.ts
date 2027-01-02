import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { buildHeaderSignature } from "@/modules/prospects/import-signature";
import { NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  mapping: z.record(z.string(), z.string()).optional(),
  mappingOptions: z
    .object({
      dateOrder: z.enum(["DMY", "MDY"]).optional(),
      statusOverrides: z.record(z.string(), z.string()).optional(),
      campaignMode: z
        .enum(["none", "fixed", "sheet_name", "file_name", "column"])
        .optional(),
      campaignFixedName: z.string().nullable().optional(),
      sourceDescription: z.string().nullable().optional(),
      sourceCategory: z.string().nullable().optional(),
      assignedToId: z.string().uuid().nullable().optional(),
    })
    .optional(),
  included: z.boolean().optional(),
  headerRowIndex: z.number().int().min(0).optional(),
  mapIndividually: z.boolean().optional(),
});

type Params = { params: Promise<{ id: string; sheetId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id, sheetId } = await params;
  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const sheet = await prisma.importSheet.findFirst({
    where: { id: sheetId, file: { importId: id } },
  });
  if (!sheet) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const updated = await prisma.importSheet.update({
    where: { id: sheetId },
    data: {
      ...(parsed.data.mapping ? { mapping: parsed.data.mapping } : {}),
      ...(parsed.data.mappingOptions
        ? { mappingOptions: parsed.data.mappingOptions }
        : {}),
      ...(parsed.data.included !== undefined
        ? { included: parsed.data.included }
        : {}),
      ...(parsed.data.headerRowIndex !== undefined
        ? { headerRowIndex: parsed.data.headerRowIndex }
        : {}),
      ...(parsed.data.mapIndividually !== undefined
        ? { mapIndividually: parsed.data.mapIndividually }
        : {}),
    },
  });

  return NextResponse.json({ sheet: updated });
}

const copySchema = z.object({
  targetHeaderSignature: z.array(z.string()).optional(),
});

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.IMPORTS_CREATE);
  if (auth.response) return auth.response;

  const { id, sheetId } = await params;
  const json = await request.json().catch(() => ({}));
  const parsedCopy = copySchema.safeParse(json);
  const targetHeaders = parsedCopy.success
    ? parsedCopy.data.targetHeaderSignature
    : undefined;

  const source = await prisma.importSheet.findFirst({
    where: { id: sheetId, file: { importId: id } },
  });
  if (!source || !source.mapping) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const signature = buildHeaderSignature(source.headers as string[]);
  const siblings = await prisma.importSheet.findMany({
    where: { file: { importId: id } },
  });

  let updated = 0;
  for (const sheet of siblings) {
    const sig = buildHeaderSignature(sheet.headers as string[]);
    if (sig !== signature) continue;
    if (targetHeaders && !targetHeaders.includes(sig)) continue;
    await prisma.importSheet.update({
      where: { id: sheet.id },
      data: {
        mapping: source.mapping,
        mappingOptions: source.mappingOptions ?? undefined,
      },
    });
    updated++;
  }

  return NextResponse.json({ updated });
}