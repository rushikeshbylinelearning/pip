import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { getOrganizationPatternDetail } from "@/modules/organizations/pattern-detail";
import { NextResponse } from "next/server";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  if (auth.response) return auth.response;

  const { id } = await params;
  const detail = await getOrganizationPatternDetail(id, auth.session);
  if (!detail) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(detail);
}

const patchSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  type: z
    .enum([
      "GROUP",
      "COMPANY",
      "SCHOOL",
      "UNIVERSITY",
      "GOVERNMENT",
      "NONPROFIT",
      "OTHER",
    ])
    .optional(),
  country: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  industry: z.string().nullable().optional(),
  sizeRange: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_EDIT);
  if (auth.response) return auth.response;
  const { id } = await params;
  const body = patchSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const before = await prisma.organization.findUnique({ where: { id } });
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const updated = await prisma.organization.update({
    where: { id },
    data: body.data,
  });

  await prisma.auditLog.create({
    data: {
      userId: auth.session.id,
      entityType: "Organization",
      entityId: id,
      action: "UPDATE",
      oldValues: before as object,
      newValues: body.data as object,
    },
  });

  return NextResponse.json({ organization: updated });
}