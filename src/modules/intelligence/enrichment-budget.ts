import { prisma } from "@/lib/db";
import type { EnrichmentSettings } from "@/modules/intelligence/enrichment-settings";
import { dayStart, monthStart } from "@/modules/intelligence/verification-budget";

export async function enrichmentCreditsUsedSince(since: Date): Promise<number> {
  const agg = await prisma.enrichmentAttempt.aggregate({
    where: { createdAt: { gte: since }, costCredits: { gt: 0 } },
    _sum: { costCredits: true },
  });
  return agg._sum.costCredits ?? 0;
}

export async function enrichmentCreditsByUserSince(userId: string, since: Date) {
  const agg = await prisma.enrichmentAttempt.aggregate({
    where: {
      createdAt: { gte: since },
      requestedById: userId,
      costCredits: { gt: 0 },
    },
    _sum: { costCredits: true },
  });
  return agg._sum.costCredits ?? 0;
}

export async function getEnrichmentBudgetSnapshot(
  settings: EnrichmentSettings,
  userId?: string,
  now = new Date(),
) {
  const monthlyUsed = await enrichmentCreditsUsedSince(monthStart(now));
  const dailyUsed = await enrichmentCreditsUsedSince(dayStart(now));
  const userDailyUsed = userId
    ? await enrichmentCreditsByUserSince(userId, dayStart(now))
    : 0;
  const monthlyRemaining = Math.max(0, settings.monthlyCreditBudget - monthlyUsed);
  const dailyRemaining = Math.max(0, settings.dailyCap - dailyUsed);
  const userDailyRemaining = userId
    ? Math.max(0, settings.perUserDailyCap - userDailyUsed)
    : settings.perUserDailyCap;
  return {
    monthlyUsed,
    monthlyBudget: settings.monthlyCreditBudget,
    monthlyRemaining,
    dailyUsed,
    dailyCap: settings.dailyCap,
    dailyRemaining,
    userDailyUsed,
    perUserDailyCap: settings.perUserDailyCap,
    userDailyRemaining,
    remaining: Math.min(monthlyRemaining, dailyRemaining, userDailyRemaining),
  };
}
