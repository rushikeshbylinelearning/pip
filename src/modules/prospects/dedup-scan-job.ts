import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { getDedupWeights } from "./dedup-settings";
import { pairIds, scoreProspectPair } from "./dedup";
import { activeProspectWhere } from "./active-prospect";

export async function runDedupScan(options?: {
  backgroundJobId?: string;
  organizationId?: string;
  since?: Date;
}): Promise<{ pairs: number }> {
  const weights = await getDedupWeights();
  const since =
    options?.since ??
  (await getLastScanAt()) ??
    new Date(Date.now() - 24 * 60 * 60 * 1000);

  const keys = await prisma.prospect.findMany({
    where: {
      ...activeProspectWhere,
      dedupKey: { not: null },
      updatedAt: { gte: since },
      ...(options?.organizationId
        ? { organizationId: options.organizationId }
        : {}),
    },
    select: { dedupKey: true },
    distinct: ["dedupKey"],
    take: 500,
  });

  let pairs = 0;

  for (const { dedupKey } of keys) {
    if (!dedupKey) continue;
    const group = await prisma.prospect.findMany({
      where: { ...activeProspectWhere, dedupKey },
      include: {
        organization: { select: { name: true } },
        emails: { take: 5 },
        identifiers: { where: { type: "LINKEDIN" }, take: 3 },
      },
      take: 100,
    });

    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        if (a.organizationId && b.organizationId && a.organizationId !== b.organizationId) {
          continue;
        }
        const profileA = toProfile(a);
        const profileB = toProfile(b);
        const scored = scoreProspectPair(profileA, profileB, weights);
        if (scored.band === "ignore") continue;

        const { prospectAId, prospectBId } = pairIds(a.id, b.id);
        const blocked = await prisma.duplicateCandidate.findFirst({
          where: {
            prospectAId,
            prospectBId,
            status: "NOT_DUPLICATE",
          },
        });
        if (blocked) continue;

        await prisma.duplicateCandidate.upsert({
          where: { prospectAId_prospectBId: { prospectAId, prospectBId } },
          create: {
            prospectAId,
            prospectBId,
            score: scored.score,
            reasons: scored.reasons as Prisma.InputJsonValue,
            detectedBy: options?.backgroundJobId ?? "dedup-scan",
          },
          update: {
            score: scored.score,
            reasons: scored.reasons as Prisma.InputJsonValue,
            status: "OPEN",
          },
        });
        pairs++;
      }
    }

    if (options?.backgroundJobId) {
      await prisma.backgroundJob.update({
        where: { id: options.backgroundJobId },
        data: { processed: { increment: 1 } },
      });
    }
  }

  await prisma.setting.upsert({
    where: { key: "dedup.lastScanAt" },
    create: { key: "dedup.lastScanAt", value: new Date().toISOString() },
    update: { value: new Date().toISOString() },
  });

  return { pairs };
}

async function getLastScanAt(): Promise<Date | null> {
  const row = await prisma.setting.findUnique({ where: { key: "dedup.lastScanAt" } });
  if (typeof row?.value === "string") return new Date(row.value);
  return null;
}

function toProfile(p: {
  id: string;
  normalizedFirst: string;
  normalizedLast: string;
  organizationId: string | null;
  organization: { name: string } | null;
  normalizedLinkedin: string | null;
  title: string | null;
  city: string | null;
  country: string | null;
  emails: { normalizedEmail: string }[];
  identifiers: { normalizedValue: string }[];
}) {
  return {
    id: p.id,
    normalizedFirst: p.normalizedFirst,
    normalizedLast: p.normalizedLast,
    organizationId: p.organizationId,
    organizationName: p.organization?.name ?? null,
    linkedinUrls: [
      ...(p.normalizedLinkedin ? [p.normalizedLinkedin] : []),
      ...p.identifiers.map((i) => i.normalizedValue),
    ],
    emails: p.emails.map((e) => e.normalizedEmail),
    city: p.city,
    country: p.country,
    title: p.title,
  };
}