import { requireAdminApi } from "@/lib/api-admin";
import { requireUserApi } from "@/lib/api-user";
import { prisma } from "@/lib/db";
import {
  linkDomainWithEvidence,
  recomputeOrganizationDomains,
} from "@/modules/organizations/domain-service";
import { NextResponse } from "next/server";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  const auth = await requireUserApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const domains = await prisma.organizationDomain.findMany({
    where: { organizationId: id },
    orderBy: [{ isPrimary: "desc" }, { domain: "asc" }],
    include: { evidence: { take: 5, orderBy: { createdAt: "desc" } } },
  });
  return NextResponse.json({ domains });
}

const createSchema = z.object({
  domain: z.string().min(3),
  notes: z.string().optional(),
});

export async function POST(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const body = createSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const link = await linkDomainWithEvidence(tx, {
      organizationId: id,
      domain: body.data.domain,
      evidenceType: "MANUAL",
      source: "MANUAL",
      userId: auth.session.id,
      detail: { notes: body.data.notes },
    });
    if (!link.ok) return link;
    await recomputeOrganizationDomains(id, tx);
    return link;
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 409 });
  }
  await prisma.auditLog.create({
    data: {
      userId: auth.session.id,
      entityType: "Organization",
      entityId: id,
      action: "DOMAIN_ADD",
      oldValues: {},
      newValues: { domain: body.data.domain.toLowerCase() },
    },
  });
  return NextResponse.json({ ok: true, organizationDomainId: result.organizationDomainId });
}

const deleteSchema = z.object({ domainId: z.string().uuid() });

export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAdminApi();
  if (auth.response) return auth.response;
  const { id } = await params;
  const body = deleteSchema.safeParse(await request.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const row = await prisma.organizationDomain.findFirst({
    where: { id: body.data.domainId, organizationId: id },
  });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.organizationDomain.delete({ where: { id: row.id } });
  await recomputeOrganizationDomains(id);
  await prisma.auditLog.create({
    data: {
      userId: auth.session.id,
      entityType: "Organization",
      entityId: id,
      action: "DOMAIN_REMOVE",
      oldValues: { domain: row.domain },
      newValues: {},
    },
  });
  return NextResponse.json({ ok: true });
}