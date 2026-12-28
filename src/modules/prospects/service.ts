import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { getProspectVisibility } from "@/modules/settings/service";
import type { Prisma, ProspectStatus } from "@prisma/client";
import type { ListProspectsInput } from "./types";
import { activeProspectWhere } from "./active-prospect";

const MAX_PAGE_SIZE = 500;

export { queryProspectGrid, explainProspectSearch } from "./grid-query";
export type { ProspectGridQueryInput, ProspectGridResult } from "./grid-types";

export async function prospectVisibilityWhere(
  session: SessionUser,
): Promise<Prisma.ProspectWhereInput> {
  if (session.role === "ADMIN") {
    return {};
  }

  const visibility = await getProspectVisibility();
  if (visibility === "ASSIGNED_ONLY") {
    return { assignedToId: session.id };
  }

  return {};
}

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