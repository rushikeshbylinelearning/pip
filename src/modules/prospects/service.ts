import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import type { Prisma, ProspectStatus } from "@prisma/client";
import type { ListProspectsInput } from "./types";
import { activeProspectWhere } from "./active-prospect";
import { prospectVisibilityWhere } from "./visibility";

const MAX_PAGE_SIZE = 500;

export { queryProspectGrid, explainProspectSearch } from "./grid-query";
export type { ProspectGridQueryInput, ProspectGridResult } from "./grid-types";
export { prospectVisibilityWhere } from "./visibility";

export async function listProspects(
  session: SessionUser,
  input: ListProspectsInput,
) {
  const pageSize = Math.min(Math.max(input.pageSize, 1), MAX_PAGE_SIZE);
  const page = Math.max(input.page, 1);
  const skip = (page - 1) * pageSize;

  const visibilityWhere = await prospectVisibilityWhere(session);
  const where: Prisma.ProspectWhereInput = {
    ...activeProspectWhere,
    ...visibilityWhere,
    ...(input.status ? { status: input.status } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.prospect.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip,
      take: pageSize,
    }),
    prisma.prospect.count({ where }),
  ]);

  return { items, total, page, pageSize };
}

export async function getProspectById(session: SessionUser, id: string) {
  const visibilityWhere = await prospectVisibilityWhere(session);
  return prisma.prospect.findFirst({
    where: { id, ...activeProspectWhere, ...visibilityWhere },
    include: { emails: true, organization: true },
  });
}

export async function findVisibleProspect(
  session: SessionUser,
  id: string,
): Promise<{ id: string; organizationId: string | null } | null> {
  const visibilityWhere = await prospectVisibilityWhere(session);
  return prisma.prospect.findFirst({
    where: { id, ...activeProspectWhere, ...visibilityWhere },
    select: { id: true, organizationId: true },
  });
}

export async function filterVisibleProspectIds(
  session: SessionUser,
  ids: string[],
): Promise<string[]> {
  if (!ids.length) return [];
  const visibilityWhere = await prospectVisibilityWhere(session);
  const rows = await prisma.prospect.findMany({
    where: { id: { in: ids }, ...activeProspectWhere, ...visibilityWhere },
    select: { id: true },
  });
  const allowed = new Set(rows.map((r) => r.id));
  return ids.filter((id) => allowed.has(id));
}

export async function prospectIsVisible(
  session: SessionUser,
  prospectId: string,
): Promise<boolean> {
  return (await findVisibleProspect(session, prospectId)) != null;
}

export async function updateProspectStatus(
  session: SessionUser,
  prospectId: string,
  userId: string,
  status: ProspectStatus,
  expectedVersion: number,
) {
  const visibilityWhere = await prospectVisibilityWhere(session);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.prospect.findFirst({
      where: { id: prospectId, ...activeProspectWhere, ...visibilityWhere },
    });
    if (!existing) {
      return { ok: false as const, error: "NOT_FOUND" as const };
    }
    if (existing.version !== expectedVersion) {
      return { ok: false as const, error: "VERSION_CONFLICT" as const };
    }

    const updated = await tx.prospect.update({
      where: { id: prospectId },
      data: {
        status,
        version: { increment: 1 },
      },
    });

    await tx.auditLog.create({
      data: {
        userId,
        entityType: "Prospect",
        entityId: prospectId,
        action: "STATUS_CHANGE",
        oldValues: { status: existing.status, version: existing.version },
        newValues: { status: updated.status, version: updated.version },
      },
    });

    return { ok: true as const, prospect: updated };
  });
}