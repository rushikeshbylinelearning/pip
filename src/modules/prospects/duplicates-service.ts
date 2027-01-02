import { prisma } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { prospectVisibilityWhere } from "./service";
import { activeProspectWhere } from "./active-prospect";
import type { DuplicateCandidateStatus, Prisma } from "@prisma/client";

export async function countOpenDuplicates(): Promise<number> {
  return prisma.duplicateCandidate.count({ where: { status: "OPEN" } });
}

export async function listDuplicateCandidates(
  session: SessionUser,
  input: {
    page: number;
    pageSize: number;
    band?: "strong" | "possible";
    status?: DuplicateCandidateStatus;
    organizationId?: string;
    detectedBy?: string;
  },
) {
  const visibility = await prospectVisibilityWhere(session);
  const weights = await import("./dedup-settings").then((m) => m.getDedupWeights());

  const scoreFilter: Prisma.IntFilter | undefined =
    input.band === "strong"
      ? { gte: weights.strongThreshold }
      : input.band === "possible"
        ? { gte: weights.possibleThreshold, lt: weights.strongThreshold }
        : undefined;

  const where: Prisma.DuplicateCandidateWhereInput = {
    status: input.status ?? "OPEN",
    ...(scoreFilter ? { score: scoreFilter } : {}),
    ...(input.detectedBy ? { detectedBy: { contains: input.detectedBy } } : {}),
    prospectA: { ...activeProspectWhere, ...visibility },
    prospectB: { ...activeProspectWhere, ...visibility },
    ...(input.organizationId
      ? {
          OR: [
            { prospectA: { organizationId: input.organizationId } },
            { prospectB: { organizationId: input.organizationId } },
          ],
        }
      : {}),
  };

  const skip = (input.page - 1) * input.pageSize;
  const [items, total] = await Promise.all([
    prisma.duplicateCandidate.findMany({
      where,
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      skip,
      take: input.pageSize,
      include: {
        prospectA: {
          include: {
            organization: true,
            emails: { where: { isPrimary: true }, take: 1 },
          },
        },
        prospectB: {
          include: {
            organization: true,
            emails: { where: { isPrimary: true }, take: 1 },
          },
        },
      },
    }),
    prisma.duplicateCandidate.count({ where }),
  ]);

  return { items, total, page: input.page, pageSize: input.pageSize };
}

export async function markNotDuplicate(
  session: SessionUser,
  candidateId: string,
): Promise<boolean> {
  const visibility = await prospectVisibilityWhere(session);
  const row = await prisma.duplicateCandidate.findFirst({
    where: {
      id: candidateId,
      prospectA: { ...activeProspectWhere, ...visibility },
      prospectB: { ...activeProspectWhere, ...visibility },
    },
  });
  if (!row) return false;
  await prisma.duplicateCandidate.update({
    where: { id: candidateId },
    data: {
      status: "NOT_DUPLICATE",
      reviewedById: session.id,
      reviewedAt: new Date(),
    },
  });
  return true;
}

export async function getProspectDuplicateCandidates(
  session: SessionUser,
  prospectId: string,
) {
  const visibility = await prospectVisibilityWhere(session);
  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, ...activeProspectWhere, ...visibility },
  });
  if (!prospect) return null;

  return prisma.duplicateCandidate.findMany({
    where: {
      status: "OPEN",
      OR: [{ prospectAId: prospectId }, { prospectBId: prospectId }],
      prospectA: { ...activeProspectWhere, ...visibility },
      prospectB: { ...activeProspectWhere, ...visibility },
    },
    orderBy: { score: "desc" },
    include: {
      prospectA: { include: { organization: true } },
      prospectB: { include: { organization: true } },
    },
  });
}