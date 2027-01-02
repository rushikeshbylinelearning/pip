import { withPermission } from "@/lib/with-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { normalizeOrgName } from "@/lib/normalize";
import { NextResponse } from "next/server";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_VIEW);
  if (auth.response) return auth.response;
  const { id } = await params;
  const org = await prisma.organization.findFirst({
    where: { id, mergedIntoId: null },
    select: { id: true },
  });
  if (!org) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const aliases = await prisma.organizationAlias.findMany({
    where: { organizationId: id },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({ aliases });
}

const postSchema = z.object({ name: z.string().min(1) });

export async function POST(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_EDIT);
  if (auth.response) return auth.response;
  const { id } = await params;
  const body = postSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const name = body.data.name.trim();
  const alias = await prisma.organizationAlias.upsert({
    where: {
      organizationId_normalizedName: {
        organizationId: id,
        normalizedName: normalizeOrgName(name),
      },
    },
    create: {
      organizationId: id,
      name,
      normalizedName: normalizeOrgName(name),
      source: "MANUAL",
    },
    update: {},
  });
  return NextResponse.json({ alias });
}

const deleteSchema = z.object({ aliasId: z.string().uuid() });

export async function DELETE(request: Request, { params }: Params) {
  const auth = await withPermission(PERMISSIONS.ORGANIZATIONS_EDIT);
  if (auth.response) return auth.response;
  const { id } = await params;
  const body = deleteSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  await prisma.organizationAlias.deleteMany({
    where: { id: body.data.aliasId, organizationId: id },
  });
  return NextResponse.json({ ok: true });
}