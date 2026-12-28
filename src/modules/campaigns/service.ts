import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";

export async function listCampaignsWithStats() {
  const campaigns = await prisma.campaign.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });

  const ids = campaigns.map((c) => c.id);
  if (!ids.length) return [];

  const counts = await prisma.campaignProspect.groupBy({
    by: ["campaignId"],
    where: { campaignId: { in: ids } },
    _count: { prospectId: true },
  });
  const lastActs = await prisma.$queryRaw<
    { campaignId: string; lastAt: Date | null }[]
  >`
    SELECT "campaignId", MAX("occurredAt") AS "lastAt"
    FROM "Activity"
    WHERE "campaignId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY "campaignId"
  `;

  const countBy = new Map(counts.map((c) => [c.campaignId, c._count.prospectId]));
  const lastBy = new Map(lastActs.map((l) => [l.campaignId, l.lastAt]));

  return campaigns.map((c) => {
    return {
      ...c,
      prospectCount: countBy.get(c.id) ?? 0,
      lastActivityAt: lastBy.get(c.id)?.toISOString() ?? null,
    };
  });
}

export async function createCampaign(input: {
  name: string;
  description?: string;
}) {
  return prisma.campaign.create({
    data: {
      name: input.name.trim(),
      description: input.description?.trim() || null,
      active: true,
    },
  });
}

export async function updateCampaign(
  id: string,
  input: { name?: string; description?: string | null; active?: boolean },
) {
  return prisma.campaign.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    },
  });
}

export async function getCampaignById(id: string) {
  return prisma.campaign.findUnique({ where: { id } });
}