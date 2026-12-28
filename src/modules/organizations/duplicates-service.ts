import { prisma } from "@/lib/db";
import type { OrgDuplicateCandidateStatus } from "@prisma/client";

export async function listOrgDuplicateCandidates(input: {
  status?: OrgDuplicateCandidateStatus;
  page?: number;
  pageSize?: number;
}) {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 50;
  const status = input.status ?? "OPEN";

  const [total, items] = await prisma.$transaction([
    prisma.orgDuplicateCandidate.count({ where: { status } }),
    prisma.orgDuplicateCandidate.findMany({
      where: { status },
      orderBy: { score: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        orgA: {
          select: {
            id: true,
            name: true,
            domain: true,
            country: true,
            website: true,
            _count: { select: { prospects: true } },
            orgDomains: { select: { domain: true, isPrimary: true } },
            aliases: { take: 5, select: { name: true } },
            emailPatterns: { orderBy: { confidence: "desc" }, take: 3 },
          },
        },
        orgB: {
          select: {
            id: true,
            name: true,
            domain: true,
            country: true,
            website: true,
            _count: { select: { prospects: true } },
            orgDomains: { select: { domain: true, isPrimary: true } },
            aliases: { take: 5, select: { name: true } },
            emailPatterns: { orderBy: { confidence: "desc" }, take: 3 },
          },
        },
      },
    }),
  ]);

  return { total, items, page, pageSize };
}